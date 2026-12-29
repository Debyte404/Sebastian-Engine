"""Packages blender_addon/sebastian_engine into site/downloads/sebastian-engine-blender-addon.zip."""

import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ADDON_DIR = ROOT / "blender_addon" / "sebastian_engine"
OUT_ZIP = ROOT / "site" / "downloads" / "sebastian-engine-blender-addon.zip"


def main():
    OUT_ZIP.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(ADDON_DIR.rglob("*")):
            if path.is_file() and "__pycache__" not in path.parts and not path.name.endswith(".pyc"):
                arcname = Path("sebastian_engine") / path.relative_to(ADDON_DIR)
                zf.write(path, arcname)
    print(f"Packaged {OUT_ZIP} ({OUT_ZIP.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
