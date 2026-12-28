"""Headless Blender 4.0+ Cycles renderer for Sebastian Engine demo scenes.

Reads real simulation JSON exported by:
    cargo run -p sebastian-app -- --export-demos site/data/demos

Renders studio-lit optical-lab stills (and optional MP4 simulation loops via FFmpeg):
    blender --background --python scripts/render_blender.py -- --mode all
"""

import json
import math
import os
import subprocess
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "site" / "data" / "demos"
OUT_DIR = ROOT / "site" / "media"


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    mode = "stills"
    samples = 48
    if "--mode" in argv:
        mode = argv[argv.index("--mode") + 1]
    if "--samples" in argv:
        samples = int(argv[argv.index("--samples") + 1])
    return mode, samples


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def configure_cycles(width, height, samples, use_filmic=True):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 4
    # Enable OpenImageDenoise when compiled into this Blender build.
    try:
        scene.cycles.use_denoising = True
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        scene.cycles.use_denoising = False

    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    if use_filmic:
        try:
            scene.view_settings.view_transform = "AgX"
            scene.view_settings.look = "AgX - Medium High Contrast"
        except Exception:
            scene.view_settings.view_transform = "Filmic"
            scene.view_settings.look = "Medium High Contrast"
    scene.view_settings.exposure = 0.25


def make_material(name, base_color, metallic=0.0, roughness=0.4, emission=None, emission_strength=0.0, transmission=0.0, ior=1.45):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    elif "Transmission" in bsdf.inputs:
        bsdf.inputs["Transmission"].default_value = transmission
    if emission is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def setup_studio(floor_z=-2.2, world_color=(0.018, 0.020, 0.024)):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("ObservatoryWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*world_color, 1.0)
    bg.inputs["Strength"].default_value = 0.85

    # Matte anodized slate seamless studio floor (oversized so no corner edge appears).
    bpy.ops.mesh.primitive_plane_add(size=180.0, location=(0.0, 0.0, floor_z))
    floor = bpy.context.active_object
    floor.name = "StudioFloor"
    floor_mat = make_material("SlateFloor", (0.032, 0.034, 0.039), metallic=0.14, roughness=0.56)
    floor.data.materials.append(floor_mat)

    # Key light: warm tungsten softbox (upper front-right).
    bpy.ops.object.light_add(type="AREA", location=(5.5, -5.0, 6.2))
    key = bpy.context.active_object
    key.name = "KeyLight"
    key.data.energy = 620.0
    key.data.size = 4.2
    key.data.color = (1.0, 0.90, 0.76)
    aim_at(key, Vector((0.0, 0.0, 0.0)))

    # Rim light: cool optical steel strip (back-left) for crisp silhouette separation.
    bpy.ops.object.light_add(type="AREA", location=(-6.0, 5.2, 4.0))
    rim = bpy.context.active_object
    rim.name = "RimLight"
    rim.data.energy = 420.0
    rim.data.size = 5.0
    rim.data.color = (0.76, 0.86, 1.0)
    aim_at(rim, Vector((0.0, 0.0, 0.2)))

    # Gentle overhead fill.
    bpy.ops.object.light_add(type="AREA", location=(0.0, -1.0, 7.8))
    fill = bpy.context.active_object
    fill.name = "TopFill"
    fill.data.energy = 110.0
    fill.data.size = 6.5
    fill.data.color = (0.94, 0.95, 0.98)
    aim_at(fill, Vector((0.0, 0.0, 0.0)))


def aim_at(obj, target: Vector):
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def setup_camera(loc, target=(0.0, 0.0, 0.0), lens=48.0, fstop=4.0):
    bpy.ops.object.camera_add(location=loc)
    cam = bpy.context.active_object
    cam.data.lens = lens
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (Vector(loc) - Vector(target)).length
    cam.data.dof.aperture_fstop = fstop
    aim_at(cam, Vector(target))
    bpy.context.scene.camera = cam
    return cam


def add_cylinder_between(p0, p1, radius, mat, collection, segments=16, name="Strut"):
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-5:
        return None
    mid = (v0 + v1) * 0.5
    mesh = bpy.data.meshes.new(name + "_mesh")
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)

    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=length, location=mid)
    cyl = bpy.context.active_object
    cyl.rotation_mode = "QUATERNION"
    cyl.rotation_quaternion = diff.to_track_quat("Z", "Y")
    bpy.data.objects.remove(obj, do_unlink=True)
    cyl.name = name
    cyl.data.materials.append(mat)
    for col in list(cyl.users_collection):
        col.objects.unlink(cyl)
    collection.objects.link(cyl)
    return cyl


def build_tube_curve(points, bevel_radius, mat, name="CurveTube"):
    curve = bpy.data.curves.new(name, type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = bevel_radius
    curve.bevel_resolution = 6
    curve.resolution_u = 8
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for i, p in enumerate(points):
        spline.points[i].co = (p[0], p[1], p[2], 1.0)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def build_strut_network(verts, edges, radius, mat, name="Network"):
    """Builds a single fast merged mesh of cylindrical struts for crisp Cycles rendering."""
    import bmesh

    bm = bmesh.new()
    z_axis = Vector((0.0, 0.0, 1.0))
    for p0_idx, p1_idx in edges:
        v0 = Vector(verts[p0_idx])
        v1 = Vector(verts[p1_idx])
        diff = v1 - v0
        length = diff.length
        if length < 1e-5:
            continue
        mid = (v0 + v1) * 0.5
        rot = z_axis.rotation_difference(diff.normalized()).to_matrix().to_4x4()
        xform = Matrix.Translation(mid) @ rot
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=12,
            radius1=radius,
            radius2=radius,
            depth=length,
            matrix=xform,
        )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def build_node_spheres(verts, radius, mat, name="Nodes"):
    import bmesh

    bm = bmesh.new()
    for p in verts:
        bmesh.ops.create_uvsphere(
            bm, u_segments=16, v_segments=10, radius=radius, matrix=Matrix.Translation(Vector(p))
        )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def to_blender_coords(p):
    # Map simulation (x, y, z) -> Blender (x, z, y) so physics Y/W feel upright.
    return (p[0], p[2], p[1])


def render_euler_arnold_still(samples):
    data = json.loads((DATA_DIR / "euler-arnold-4d.json").read_text())
    frame = data["frames"][28]
    verts = [to_blender_coords(v) for v in frame["verts3"]]
    edges = data["edges"]
    slice_pts = [to_blender_coords(p) for p in frame["slice"]]
    orbit = [to_blender_coords(p) for p in data["orbit_trail"]]

    clear_scene()
    configure_cycles(1600, 1000, samples)
    setup_studio(floor_z=-2.35, world_color=(0.015, 0.016, 0.020))

    mat_ti = make_material("Titanium", (0.58, 0.61, 0.66), metallic=0.92, roughness=0.26)
    mat_brass = make_material(
        "MachinedBrass",
        (0.84, 0.62, 0.30),
        metallic=0.94,
        roughness=0.19,
        emission=(0.84, 0.58, 0.24),
        emission_strength=0.12,
    )
    mat_slice = make_material(
        "SliceMarker",
        (0.92, 0.62, 0.24),
        metallic=0.25,
        roughness=0.18,
        emission=(0.95, 0.60, 0.20),
        emission_strength=1.05,
    )
    mat_orbit = make_material(
        "OrbitSteel",
        (0.42, 0.72, 0.78),
        metallic=0.78,
        roughness=0.22,
        emission=(0.32, 0.66, 0.72),
        emission_strength=0.45,
    )
    mat_core = make_material(
        "SmokedObsidian", (0.07, 0.08, 0.10), metallic=0.78, roughness=0.10
    )

    # Split edges by w-depth so outer vs inner 4D shells read unmistakably.
    ws = frame["w"]
    inner_edges = [e for e in edges if 0.5 * (ws[e[0]] + ws[e[1]]) < 0.0]
    outer_edges = [e for e in edges if 0.5 * (ws[e[0]] + ws[e[1]]) >= 0.0]

    build_strut_network(verts, inner_edges, 0.042, mat_brass, "InnerShell")
    build_strut_network(verts, outer_edges, 0.036, mat_ti, "OuterShell")
    build_node_spheres(verts, 0.088, mat_ti, "Vertices")
    if slice_pts:
        build_node_spheres(slice_pts, 0.11, mat_slice, "WSliceNodes")

    # Add a central machined glass core sphere as an optical lens reference.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=0.46, location=(0, 0, 0))
    core = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    core.data.materials.append(mat_core)

    build_tube_curve(orbit, 0.022, mat_orbit, "CurvedOrbit")
    # Orbiter sphere along trail
    orb = to_blender_coords(frame["orbiter"])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=0.14, location=orb)
    orb_obj = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    orb_obj.data.materials.append(mat_brass)

    # Camera offset so left third of hero stays calm for headline text!
    setup_camera(loc=(5.6, -6.2, 2.55), target=(-1.05, 0.0, 0.05), lens=44.0, fstop=5.0)
    out = OUT_DIR / "hero-euler-arnold.png"
    bpy.context.scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)


def render_regge_star_still(samples):
    data = json.loads((DATA_DIR / "regge-curvature-star.json").read_text())
    frame = data["frames"][52]
    pts = [to_blender_coords(p) for p in frame["pts3"]]
    hinge = data["hinge"]
    edges_info = data["edges"]
    fixed_edges = [(u, v) for u, v, fx in edges_info if fx == 1]
    free_edges = [(u, v) for u, v, fx in edges_info if fx == 0]
    hr, hg, hb = [c / 255.0 for c in frame["hinge_rgb"]]

    clear_scene()
    configure_cycles(1280, 800, samples)
    setup_studio(floor_z=-1.65, world_color=(0.017, 0.018, 0.022))

    mat_steel = make_material("BoundarySteel", (0.40, 0.44, 0.50), metallic=0.88, roughness=0.32)
    mat_brass = make_material("InteriorHingeBrass", (0.88, 0.64, 0.28), metallic=0.95, roughness=0.16)
    mat_hinge_glass = make_material(
        "HingeCurvatureGlass",
        (hr * 0.85, hg * 0.75, hb * 0.95),
        metallic=0.18,
        roughness=0.16,
        transmission=0.22,
        emission=(hr, hg, hb),
        emission_strength=0.48,
    )
    mat_hol = make_material(
        "HolonomyVector",
        (hr, hg, hb),
        metallic=0.45,
        roughness=0.18,
        emission=(hr, hg, hb),
        emission_strength=0.85,
    )

    build_strut_network(pts, fixed_edges, 0.022, mat_steel, "BoundaryEdges")
    build_strut_network(pts, free_edges, 0.052, mat_brass, "InteriorHingeEdges")
    build_node_spheres([pts[i] for i in hinge], 0.085, mat_brass, "HingeVerts")
    build_node_spheres([pts[i] for i in range(3, len(pts))], 0.062, mat_steel, "RingVerts")

    # Central triangular hinge plate (solidified frosted curvature glass).
    mesh = bpy.data.meshes.new("HingePlate")
    mesh.from_pydata([pts[i] for i in hinge], [], [(0, 1, 2)])
    mesh.update()
    plate = bpy.data.objects.new("HingePlate", mesh)
    bpy.context.scene.collection.objects.link(plate)
    plate.data.materials.append(mat_hinge_glass)
    sol = plate.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.036
    sol.offset = 0.0

    # Holonomy arrow hovering above the hinge centroid showing rotated parallel-transported vector.
    hv = frame["hol_vec"]
    start = Vector((0.0, 0.0, 0.0))
    end = Vector((hv[0] * 1.15, hv[2] * 1.15, hv[1] * 1.15))
    build_tube_curve([start, end], 0.028, mat_hol, "HolonomyArrow")
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.068, location=end)
    tip = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    tip.data.materials.append(mat_hol)

    setup_camera(loc=(3.2, -3.9, 1.9), target=(0.0, 0.0, 0.0), lens=50.0, fstop=4.5)
    out = OUT_DIR / "demo-regge-star.png"
    bpy.context.scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)


def render_curvature_dial_still(samples):
    data = json.loads((DATA_DIR / "curvature-dial-ga4.json").read_text())
    edges = data["edges"]
    lattices = data["lattices"]

    clear_scene()
    configure_cycles(1280, 800, samples)
    setup_studio(floor_z=-1.85, world_color=(0.016, 0.017, 0.021))

    configs = [
        ("hyperbolic", (-3.1, 0.0, 0.0), (0.58, 0.56, 0.68), 0.85),
        ("euclidean", (0.0, 0.0, 0.0), (0.68, 0.70, 0.74), 0.72),
        ("spherical", (3.1, 0.0, 0.0), (0.86, 0.62, 0.30), 0.50),
    ]

    for key, offset, col, scale in configs:
        raw_pts = lattices[key]
        pts = [(p[0] * scale + offset[0], p[2] * scale + offset[1], p[1] * scale + offset[2]) for p in raw_pts]
        mat = make_material(
            f"Lattice_{key}",
            col,
            metallic=0.88,
            roughness=0.25,
            emission=col if key == "spherical" else None,
            emission_strength=0.14 if key == "spherical" else 0.0,
        )
        # Keep edges concise by rendering every lattice segment cleanly.
        build_strut_network(pts, edges, 0.014, mat, f"Net_{key}")
        # Highlight center axis node in brass.
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.09, location=offset)
        s = bpy.context.active_object
        bpy.ops.object.shade_smooth()
        s.data.materials.append(make_material(f"Center_{key}", (0.88, 0.64, 0.30), metallic=0.92, roughness=0.2))

    setup_camera(loc=(0.0, -11.4, 3.3), target=(0.0, 0.0, -0.1), lens=46.0, fstop=6.3)
    out = OUT_DIR / "demo-curvature-dial.png"
    bpy.context.scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)


def render_contact_orbits_still(samples):
    data = json.loads((DATA_DIR / "contact-ehrenfest-orbits.json").read_text())
    tracks = data["tracks"]

    clear_scene()
    configure_cycles(1280, 800, samples)
    setup_studio(floor_z=-2.2, world_color=(0.016, 0.017, 0.021))

    mat_brass = make_material(
        "GravityCore",
        (0.86, 0.62, 0.30),
        metallic=0.95,
        roughness=0.18,
        emission=(0.86, 0.58, 0.24),
        emission_strength=0.25,
    )
    mat_inv = make_material(
        "InverseCubeTrack",
        (0.88, 0.42, 0.30),
        metallic=0.7,
        roughness=0.22,
        emission=(0.90, 0.38, 0.24),
        emission_strength=0.65,
    )
    mat_curv = make_material(
        "CurvedTrack",
        (0.44, 0.72, 0.78),
        metallic=0.75,
        roughness=0.22,
        emission=(0.35, 0.68, 0.75),
        emission_strength=0.5,
    )
    mat_damp = make_material(
        "DampedTrack",
        (0.76, 0.77, 0.80),
        metallic=0.88,
        roughness=0.25,
    )

    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=0.32, location=(0, 0, 0))
    core = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    core.data.materials.append(mat_brass)

    build_tube_curve([to_blender_coords(p) for p in tracks["inverse_cube"]], 0.030, mat_inv, "InverseCube")
    build_tube_curve([to_blender_coords(p) for p in tracks["curved_confined"]], 0.030, mat_curv, "CurvedConfined")
    build_tube_curve([to_blender_coords(p) for p in tracks["contact_damped"]], 0.022, mat_damp, "ContactDamped")

    setup_camera(loc=(5.8, -8.2, 3.8), target=(0.0, 0.0, 0.55), lens=44.0, fstop=5.0)
    out = OUT_DIR / "demo-contact-orbits.png"
    bpy.context.scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)


def render_euler_arnold_animation(samples=16):
    """Renders a 36-frame Cycles loop of the real 4D Euler–Arnold tumbling tesseract."""
    data = json.loads((DATA_DIR / "euler-arnold-4d.json").read_text())
    edges = data["edges"]
    orbit = [to_blender_coords(p) for p in data["orbit_trail"]]
    frame_dir = OUT_DIR / "_frames_euler_arnold"
    frame_dir.mkdir(parents=True, exist_ok=True)

    # Take 24 evenly spaced frames from the 120 real physics frames for a crisp loop.
    selected = data["frames"][::5][:24]
    for idx, frame in enumerate(selected):
        verts = [to_blender_coords(v) for v in frame["verts3"]]
        slice_pts = [to_blender_coords(p) for p in frame["slice"]]
        ws = frame["w"]
        inner_edges = [e for e in edges if 0.5 * (ws[e[0]] + ws[e[1]]) < 0.0]
        outer_edges = [e for e in edges if 0.5 * (ws[e[0]] + ws[e[1]]) >= 0.0]

        clear_scene()
        configure_cycles(960, 600, samples)
        setup_studio(floor_z=-2.35, world_color=(0.015, 0.016, 0.020))

        mat_ti = make_material("Titanium", (0.58, 0.61, 0.66), metallic=0.92, roughness=0.26)
        mat_brass = make_material("MachinedBrass", (0.84, 0.62, 0.30), metallic=0.94, roughness=0.19)
        mat_slice = make_material(
            "SliceMarker", (0.92, 0.62, 0.24), metallic=0.25, roughness=0.18, emission=(0.95, 0.60, 0.20), emission_strength=1.0
        )
        mat_orbit = make_material(
            "OrbitSteel", (0.42, 0.72, 0.78), metallic=0.78, roughness=0.22, emission=(0.32, 0.66, 0.72), emission_strength=0.4
        )
        mat_core = make_material("SmokedObsidian", (0.07, 0.08, 0.10), metallic=0.78, roughness=0.10)

        build_strut_network(verts, inner_edges, 0.044, mat_brass, "InnerShell")
        build_strut_network(verts, outer_edges, 0.036, mat_ti, "OuterShell")
        build_node_spheres(verts, 0.088, mat_ti, "Vertices")
        if slice_pts:
            build_node_spheres(slice_pts, 0.11, mat_slice, "WSliceNodes")

        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=0.44, location=(0, 0, 0))
        core = bpy.context.active_object
        bpy.ops.object.shade_smooth()
        core.data.materials.append(mat_core)

        build_tube_curve(orbit, 0.020, mat_orbit, "CurvedOrbit")
        orb = to_blender_coords(frame["orbiter"])
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.13, location=orb)
        orb_obj = bpy.context.active_object
        bpy.ops.object.shade_smooth()
        orb_obj.data.materials.append(mat_brass)

        # Gentle slow camera parallax arc around the real physics tumble.
        ang = (idx / len(selected)) * 0.45 - 0.22
        cam_x = 6.2 * math.cos(ang - 0.78)
        cam_y = 6.2 * math.sin(ang - 0.78)
        setup_camera(loc=(cam_x, cam_y, 2.3), target=(0.0, 0.0, 0.05), lens=44.0, fstop=5.0)
        bpy.context.scene.render.filepath = str(frame_dir / f"frame_{idx:03d}.png")
        bpy.ops.render.render(write_still=True)

    mp4_out = OUT_DIR / "euler-arnold-4d.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-framerate",
            "18",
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
            str(mp4_out),
        ],
        check=True,
    )
    # Clean temporary frame PNGs after encoding MP4.
    for p in frame_dir.glob("*.png"):
        p.unlink()
    frame_dir.rmdir()


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    mode, samples = parse_args()
    if mode in ("stills", "all"):
        print(f"Rendering 4 Blender Cycles hero/demo stills at {samples} samples...")
        render_euler_arnold_still(samples)
        render_regge_star_still(samples)
        render_curvature_dial_still(samples)
        render_contact_orbits_still(samples)
    if mode in ("anim", "all"):
        print("Rendering 24-frame Blender Cycles MP4 loop for euler-arnold-4d...")
        render_euler_arnold_animation(samples=max(12, samples // 3))
    print(f"Done. Renders saved in {OUT_DIR}")


if __name__ == "__main__":
    main()
