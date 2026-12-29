"""Generates site/data/manifest.json from the exported Sebastian Engine demos,
rendered Blender Cycles media, and packaged desktop/Blender downloads.

Usage:
    python3 scripts/update_site.py [--export] [--render-mode stills|anim|all]
"""

import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE_DIR = ROOT / "site"
DATA_DIR = SITE_DIR / "data"
DEMOS_DIR = DATA_DIR / "demos"
MEDIA_DIR = SITE_DIR / "media"
DOWNLOADS_DIR = SITE_DIR / "downloads"
REPO_URL = "https://github.com/Debyte404/Sebastian-Engine"
RELEASE_BASE = f"{REPO_URL}/releases/latest/download"

DEMO_CATALOG = [
    {
        "slug": "wrecking-ball",
        "index": "01",
        "category": "classic",
        "title": "Wrecking ball vs brick wall",
        "summary": "A 36 kg steel pendulum slams into a 33-brick staggered masonry wall, propagating rigid-body impulses, spin, and floor bounce.",
        "image": "media/demo-wrecking-ball.png",
        "video": "media/wrecking-ball.mp4",
        "data": "data/demos/wrecking-ball.json",
        "crates": ["sebastian-dynamics"],
        "featured": True,
    },
    {
        "slug": "fabric-cut",
        "index": "02",
        "category": "classic",
        "title": "Fabric simulation with cuts",
        "summary": "A pinned woven sheet under gravity and breeze gets sliced open by a sweeping razor disc—or drag directly across the live viewport to tear it yourself.",
        "image": "media/demo-fabric-cut.png",
        "video": "media/fabric-cut.mp4",
        "data": "data/demos/fabric-cut.json",
        "crates": ["sebastian-dynamics"],
        "featured": False,
    },
    {
        "slug": "water-particles",
        "index": "03",
        "category": "classic",
        "title": "Water particle liquid",
        "summary": "225 SPH fluid spheres collapse in a dam-break wave, colliding around a machined brass deflector pillar inside a steel-framed tank.",
        "image": "media/demo-water-particles.png",
        "video": "media/water-particles.mp4",
        "data": "data/demos/water-particles.json",
        "crates": ["sebastian-dynamics"],
        "featured": False,
    },
    {
        "slug": "two-body-orbit",
        "index": "04",
        "category": "classic",
        "title": "Two-body binary orbit",
        "summary": "Unequal-mass gravitational partners running indefinitely via 4th-order symplectic splitting so orbital energy stays tightly bounded.",
        "image": "media/demo-two-body-orbit.png",
        "video": "media/two-body-orbit.mp4",
        "data": "data/demos/two-body-orbit.json",
        "crates": ["sebastian-dynamics"],
        "featured": False,
    },
    {
        "slug": "three-body",
        "index": "05",
        "category": "classic",
        "title": "Three-body problem",
        "summary": "An endless 3D Chenciner–Montgomery figure-eight gravitational dance weaving live chaotic braids in the browser and Blender Cycles.",
        "image": "media/demo-three-body.png",
        "video": "media/three-body.mp4",
        "data": "data/demos/three-body.json",
        "crates": ["sebastian-dynamics"],
        "featured": False,
    },
    {
        "slug": "euler-arnold-4d",
        "index": "06",
        "category": "core",
        "title": "4D Euler-Arnold tesseract",
        "summary": "An asymmetric 4D rigid body rotating across all six so(4) planes simultaneously while preserving both Casimir invariants.",
        "image": "media/hero-euler-arnold.png",
        "video": "media/euler-arnold-4d.mp4",
        "data": "data/demos/euler-arnold-4d.json",
        "crates": ["sebastian-ga4", "sebastian-dynamics"],
        "featured": False,
    },
    {
        "slug": "regge-curvature-star",
        "index": "07",
        "category": "core",
        "title": "Regge 4-simplex curvature star",
        "summary": "Five 4-simplices glued around one hinge triangle evolving purely from squared edge lengths with exact Dual-AD Schläfli gradients.",
        "image": "media/demo-regge-star.png",
        "video": None,
        "data": "data/demos/regge-curvature-star.json",
        "crates": ["sebastian-regge", "sebastian-scalar"],
        "featured": False,
    },
]


def discover_crates():
    crates_dir = ROOT / "crates"
    if not crates_dir.exists():
        return []
    return sorted(p.name for p in crates_dir.iterdir() if (p / "Cargo.toml").exists())


def discover_extra_demos():
    """Auto-discovers any new JSON demos dropped into site/data/demos/."""
    known = {d["slug"] for d in DEMO_CATALOG}
    extras = []
    if not DEMOS_DIR.exists():
        return extras
    idx = len(DEMO_CATALOG) + 1
    for p in sorted(DEMOS_DIR.glob("*.json")):
        if p.name == "telemetry.json":
            continue
        slug = p.stem
        if slug in known:
            continue
        raw = json.loads(p.read_text(encoding="utf-8"))
        img_candidate = MEDIA_DIR / f"demo-{slug}.png"
        vid_candidate = MEDIA_DIR / f"{slug}.mp4"
        extras.append(
            {
                "slug": slug,
                "index": f"{idx:02d}",
                "category": raw.get("category", "classic"),
                "title": raw.get("title", slug),
                "summary": raw.get("subtitle", ""),
                "image": f"media/{img_candidate.name}" if img_candidate.exists() else None,
                "video": f"media/{vid_candidate.name}" if vid_candidate.exists() else None,
                "data": f"data/demos/{p.name}",
                "crates": raw.get("crates", []),
                "featured": False,
            }
        )
        idx += 1
    return extras


def main():
    args = sys.argv[1:]
    if "--export" in args:
        subprocess.run(
            ["cargo", "run", "-p", "sebastian-app", "--", "--export-demos", str(DEMOS_DIR)],
            cwd=ROOT,
            check=True,
        )
    if "--render-mode" in args:
        mode = args[args.index("--render-mode") + 1]
        subprocess.run(
            ["blender", "--background", "--python", "scripts/render_blender_v2.py", "--", "--mode", mode],
            cwd=ROOT,
            check=True,
        )

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    telemetry_path = DEMOS_DIR / "telemetry.json"
    telemetry = json.loads(telemetry_path.read_text(encoding="utf-8")) if telemetry_path.exists() else {}

    demos = []
    for entry in DEMO_CATALOG + discover_extra_demos():
        item = dict(entry)
        data_file = SITE_DIR / item["data"]
        if data_file.exists():
            raw = json.loads(data_file.read_text(encoding="utf-8"))
            item["stats"] = raw.get("stats", {})
            item["frames"] = len(raw.get("frames", []))
            item["data_available"] = True
        else:
            item["stats"] = {}
            item["frames"] = 0
            item["data_available"] = False
        if item["image"] and not (SITE_DIR / item["image"]).exists():
            item["image"] = None
        if item["video"] and not (SITE_DIR / item["video"]).exists():
            item["video"] = None
        demos.append(item)

    addon_zip = DOWNLOADS_DIR / "sebastian-engine-blender-addon.zip"
    downloads = {
        "windows_launcher_exe": f"{RELEASE_BASE}/sebastian-launcher.exe",
        "windows_cli_exe": f"{RELEASE_BASE}/sebastian-app.exe",
        "blender_addon_zip": "downloads/sebastian-engine-blender-addon.zip" if addon_zip.exists() else None,
        "blender_addon_release_zip": f"{RELEASE_BASE}/sebastian-engine-blender-addon.zip",
        "blender_addon_bytes": addon_zip.stat().st_size if addon_zip.exists() else 0,
    }

    manifest = {
        "project": "Sebastian Engine",
        "repo": REPO_URL,
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "crates": discover_crates(),
        "telemetry": telemetry,
        "downloads": downloads,
        "demos": demos,
    }
    out = DATA_DIR / "manifest.json"
    out.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Updated {out} ({len(demos)} demos, addon={addon_zip.exists()})")


if __name__ == "__main__":
    main()
