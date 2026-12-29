"""Renders high-craft Blender 4.0+ Cycles stills and short MP4 loops for the 5 classic
Sebastian Engine physics demos using the repository's own Blender add-on importer.

Usage:
    blender --background --python scripts/render_blender_v2.py -- --mode stills
    blender --background --python scripts/render_blender_v2.py -- --mode anim
    blender --background --python scripts/render_blender_v2.py -- --mode all
"""

import os
import subprocess
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from blender_addon.sebastian_engine.importer import import_demo_json  # noqa: E402
from blender_addon.sebastian_engine.studio import (  # noqa: E402
    aim_at,
    configure_cycles,
    make_material,
    setup_observatory_studio,
)

DATA_DIR = ROOT / "site" / "data" / "demos"
OUT_DIR = ROOT / "site" / "media"


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    mode = "stills"
    samples = 48
    if "--mode" in argv:
        mode = argv[argv.index("--mode") + 1]
    if "--samples" in argv:
        samples = int(argv[argv.index("--samples") + 1])
    return mode, samples


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def tune_world(floor_z=0.0, world_color=(0.012, 0.014, 0.019), exposure=0.35, add_floor=True):
    setup_observatory_studio(floor_z=floor_z, world_color=world_color, add_floor=add_floor)
    bpy.context.scene.view_settings.exposure = exposure


def add_accent_rim(loc, target, energy, size, color, name="Seb_AccentRim"):
    bpy.ops.object.light_add(type="AREA", location=loc)
    lt = bpy.context.active_object
    lt.name = name
    lt.data.energy = energy
    lt.data.size = size
    lt.data.color = color
    aim_at(lt, target)
    return lt


def set_cam(loc, target, lens=40.0, fstop=5.6):
    cam = bpy.context.scene.camera
    cam.location = Vector(loc)
    cam.data.lens = lens
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (Vector(loc) - Vector(target)).length
    cam.data.dof.aperture_fstop = fstop
    aim_at(cam, target)


def encode_mp4(frame_dir: Path, out_mp4: Path, fps=16):
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-framerate",
            str(fps),
            "-i",
            str(frame_dir / "frame_%03d.png"),
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            "-crf",
            "21",
            str(out_mp4),
        ],
        check=True,
    )
    for p in frame_dir.glob("*.png"):
        p.unlink()
    frame_dir.rmdir()


def setup_wrecking_ball():
    reset_scene()
    import_demo_json(str(DATA_DIR / "wrecking-ball.json"))
    tune_world(floor_z=0.0, world_color=(0.013, 0.014, 0.018), exposure=0.4)
    # Warm terracotta floor bounce + crisp rim along the steel ball edge.
    add_accent_rim((-5.8, -3.5, 4.4), (0.6, 0.0, 1.0), 420.0, 3.2, (1.0, 0.78, 0.56), "Seb_WarmSide")
    set_cam((4.9, -6.5, 2.35), (0.55, 0.0, 1.05), lens=38.0, fstop=5.6)


def setup_fabric_cut():
    reset_scene()
    import_demo_json(str(DATA_DIR / "fabric-cut.json"))
    tune_world(floor_z=0.0, world_color=(0.011, 0.013, 0.018), exposure=-0.10)
    # Soft rim backlight behind the cloth so the cut tear pops without blowing out the floor.
    add_accent_rim((0.0, 5.4, 2.8), (0.0, 0.0, 1.35), 220.0, 6.2, (1.0, 0.85, 0.68), "Seb_ClothBacklight")
    add_accent_rim((-4.5, -3.5, 3.2), (0.0, 0.0, 1.35), 280.0, 4.0, (0.76, 0.88, 1.0), "Seb_ClothFill")
    set_cam((2.75, -5.85, 2.15), (0.05, 0.0, 1.18), lens=36.0, fstop=5.6)


def setup_two_body():
    reset_scene()
    import_demo_json(str(DATA_DIR / "two-body-orbit.json"))
    tune_world(floor_z=-1.65, world_color=(0.008, 0.010, 0.015), exposure=-0.15)
    set_cam((3.8, -6.2, 3.85), (-0.55, -0.55, -0.05), lens=42.0, fstop=5.6)


def setup_three_body():
    reset_scene()
    import_demo_json(str(DATA_DIR / "three-body.json"))
    tune_world(floor_z=-2.1, world_color=(0.008, 0.010, 0.015), exposure=-0.15)
    set_cam((4.0, -5.8, 3.45), (0.0, 0.0, -0.15), lens=40.0, fstop=5.6)


def setup_water():
    reset_scene()
    import_demo_json(str(DATA_DIR / "water-particles.json"))
    tune_world(floor_z=0.0, world_color=(0.011, 0.015, 0.021), exposure=0.22)
    # Aqua studio softbox behind tank gives sparkling refraction without floor washout.
    add_accent_rim((-2.6, 4.8, 3.8), (-0.15, 0.0, 0.65), 480.0, 4.8, (0.64, 0.88, 1.0), "Seb_WaterBack")
    add_accent_rim((3.6, -3.2, 3.4), (0.35, 0.0, 0.65), 260.0, 3.4, (1.0, 0.86, 0.66), "Seb_PillarWarm")
    set_cam((3.6, -6.1, 2.55), (0.05, 0.0, 0.85), lens=36.0, fstop=5.6)


def render_stills(samples, only=None):
    jobs = [
        ("demo-wrecking-ball.png", setup_wrecking_ball, 46, samples),
        ("demo-fabric-cut.png", setup_fabric_cut, 46, samples),
        ("demo-two-body-orbit.png", setup_two_body, 96, max(32, samples - 8)),
        ("demo-three-body.png", setup_three_body, 118, max(32, samples - 8)),
        ("demo-water-particles.png", setup_water, 24, samples),
    ]
    for filename, builder, frame, s in jobs:
        if only and filename not in only:
            continue
        print(f"=== Rendering still {filename} (frame {frame}, {s} spp) ===", flush=True)
        builder()
        configure_cycles(width=1280, height=720, samples=s)
        bpy.context.scene.frame_set(frame)
        bpy.context.scene.render.filepath = str(OUT_DIR / filename)
        bpy.ops.render.render(write_still=True)


def render_anim_clip(name, builder, frames, width=640, height=360, samples=12, fps=12):
    print(f"=== Rendering clip {name}.mp4 ({len(frames)} frames, {samples} spp) ===", flush=True)
    builder()
    configure_cycles(width=width, height=height, samples=samples)
    fdir = OUT_DIR / f"_frames_{name}"
    fdir.mkdir(parents=True, exist_ok=True)
    for i, fnum in enumerate(frames):
        bpy.context.scene.frame_set(fnum)
        bpy.context.scene.render.filepath = str(fdir / f"frame_{i:03d}.png")
        bpy.ops.render.render(write_still=True)
    encode_mp4(fdir, OUT_DIR / f"{name}.mp4", fps=fps)


def render_anims(samples):
    anim_spp = max(10, min(12, samples // 4))
    render_anim_clip("wrecking-ball", setup_wrecking_ball, list(range(28, 72, 2)), samples=anim_spp, fps=12)
    render_anim_clip("fabric-cut", setup_fabric_cut, list(range(14, 68, 3)), samples=anim_spp, fps=10)
    render_anim_clip("water-particles", setup_water, list(range(4, 46, 2)), samples=anim_spp, fps=12)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    mode, samples = parse_args()
    if mode in ("stills", "all"):
        render_stills(samples)
    elif mode == "polish":
        render_stills(
            samples,
            only={
                "demo-fabric-cut.png",
                "demo-two-body-orbit.png",
                "demo-three-body.png",
                "demo-water-particles.png",
            },
        )
    if mode in ("anim", "all"):
        render_anims(samples)
    print("ALL RENDERS COMPLETE", flush=True)


if __name__ == "__main__":
    main()
