"""Generates site/data/manifest.json from the live Git repo, Cargo workspace,
exported Sebastian Engine demos, and rendered Blender media.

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

DEMO_CATALOG = [
    {
        "slug": "euler-arnold-4d",
        "index": "01",
        "title": "4D Euler-Arnold tumbling tesseract",
        "summary": "An asymmetric 4D rigid body rotating across all six so(4) planes simultaneously via rotor conjugation, surrounded by a curved-space orbit.",
        "image": "media/hero-euler-arnold.png",
        "video": "media/euler-arnold-4d.mp4",
        "data": "data/demos/euler-arnold-4d.json",
        "crates": ["sebastian-ga4", "sebastian-dynamics"],
        "featured": True,
    },
    {
        "slug": "regge-curvature-star",
        "index": "02",
        "title": "Coordinate-free Regge curvature star",
        "summary": "Five 4-simplices glued around one interior triangle, evolving purely from squared edge lengths under Dual automatic-differentiation gradients while tracking loop holonomy.",
        "image": "media/demo-regge-star.png",
        "video": None,
        "data": "data/demos/regge-curvature-star.json",
        "crates": ["sebastian-regge", "sebastian-scalar"],
        "featured": False,
    },
    {
        "slug": "curvature-dial-ga4",
        "index": "03",
        "title": "Cayley-Klein curvature dial",
        "summary": "The exact same Motor4 translation applied to identical lattice coordinates under hyperbolic (σ = -1), Euclidean (σ = 0), and spherical (σ = +1) metrics.",
        "image": "media/demo-curvature-dial.png",
        "video": None,
        "data": "data/demos/curvature-dial-ga4.json",
        "crates": ["sebastian-ga4"],
        "featured": False,
    },
    {
        "slug": "contact-ehrenfest-orbits",
        "index": "04",
        "title": "Herglotz contact orbits and 4D gravity",
        "summary": "Flat 4D inverse-cube gravity (Ehrenfest orbital instability), curved-space orbital confinement, and geometric contact dissipation integrated without velocity clamping.",
        "image": "media/demo-contact-orbits.png",
        "video": None,
        "data": "data/demos/contact-ehrenfest-orbits.json",
        "crates": ["sebastian-dynamics", "sebastian-scalar"],
        "featured": False,
    },
]


def run_cmd(args):
    res = subprocess.run(args, cwd=ROOT, capture_output=True, text=True)
    if res.returncode != 0:
        return ""
    return res.stdout.strip()


def get_git_info():
    sha = run_cmd(["git", "rev-parse", "--short", "HEAD"]) or "local"
    branch = run_cmd(["git", "rev-parse", "--abbrev-ref", "HEAD"]) or "main"
    raw_log = run_cmd(["git", "log", "-n", "6", "--pretty=format:%h|%cs|%s"])
    commits = []
    for line in raw_log.splitlines():
        parts = line.split("|", 2)
        if len(parts) == 3:
            commits.append({"sha": parts[0], "date": parts[1], "message": parts[2]})
    return {"sha": sha, "branch": branch, "commits": commits}


def discover_crates():
    crates_dir = ROOT / "crates"
    if not crates_dir.exists():
        return []
    out = []
    for p in sorted(crates_dir.iterdir()):
        if (p / "Cargo.toml").exists():
            out.append(p.name)
    return out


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
            ["blender", "--background", "--python", "scripts/render_blender.py", "--", "--mode", mode],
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
            item["data_available"] = True
        else:
            item["stats"] = {}
            item["data_available"] = False
        if item["image"] and not (SITE_DIR / item["image"]).exists():
            item["image"] = None
        if item["video"] and not (SITE_DIR / item["video"]).exists():
            item["video"] = None
        demos.append(item)

    manifest = {
        "project": "Sebastian Engine",
        "repo": "https://github.com/Debyte404/Sebastian-Engine",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "rustc_version": run_cmd(["rustc", "--version"]) or "rustc 1.95+",
        "git": get_git_info(),
        "crates": discover_crates(),
        "telemetry": telemetry,
        "demos": demos,
    }
    out = DATA_DIR / "manifest.json"
    out.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Updated {out} ({len(demos)} demos, commit {manifest['git']['sha']})")


if __name__ == "__main__":
    main()
