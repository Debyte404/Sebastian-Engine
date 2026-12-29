"""Keyframed Blender scene importer for Sebastian Engine JSON demo exports."""

import json
import bpy
import bmesh
from mathutils import Matrix, Quaternion, Vector

from .studio import aim_at, make_material


def _to_blender_pos(p):
    # Engine is Y-up (x, y, z) -> Blender Z-up (x, -z, y)
    return Vector((float(p[0]), -float(p[2]), float(p[1])))


def _to_blender_quat(q):
    # Rotate engine quaternion (w, x, y, z) into Blender Z-up coordinates.
    # Axis map: (x, y, z) -> (x, -z, y)
    return Quaternion((float(q[0]), float(q[1]), -float(q[3]), float(q[2])))


def _ensure_collection(name="Sebastian_Sim", clear=True):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    elif clear:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
    return col


def _link_only(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def _add_camera(loc, target, col, lens=44.0, fstop=5.0):
    bpy.ops.object.camera_add(location=loc)
    cam = bpy.context.active_object
    cam.name = "Seb_Camera"
    cam.data.lens = lens
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (Vector(loc) - Vector(target)).length
    cam.data.dof.aperture_fstop = fstop
    aim_at(cam, target)
    bpy.context.scene.camera = cam
    _link_only(cam, col)
    return cam


def _add_curve_tube(name, points, radius, mat, col):
    curve = bpy.data.curves.new(name, type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 6
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.points[i].co = (pt.x, pt.y, pt.z, 1.0)
    obj = bpy.data.objects.new(name, curve)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def import_demo_json(filepath, clear_previous=True):
    """Loads any Sebastian Engine exported JSON demo and creates an animated Blender scene."""
    with open(filepath, "r", encoding="utf-8") as f:
        data = json.load(f)

    slug = data.get("slug", "")
    col = _ensure_collection("Sebastian_Sim", clear=clear_previous)
    scene = bpy.context.scene
    scene.frame_start = 1

    if slug == "wrecking-ball":
        return _import_wrecking_ball(data, col)
    if slug == "fabric-cut":
        return _import_fabric_cut(data, col)
    if slug in ("two-body-orbit", "three-body"):
        return _import_orbits(data, col)
    if slug == "water-particles":
        return _import_water(data, col)
    if slug == "euler-arnold-4d":
        return _import_tesseract(data, col)
    if slug == "regge-curvature-star":
        return _import_regge_star(data, col)
    raise ValueError(f"Unsupported Sebastian Engine demo slug: '{slug}'")


def _import_wrecking_ball(data, col):
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)

    brick_mats = [
        make_material("Seb_Brick_0", (0.58, 0.23, 0.16), roughness=0.78),
        make_material("Seb_Brick_1", (0.50, 0.19, 0.14), roughness=0.82),
        make_material("Seb_Brick_2", (0.64, 0.27, 0.18), roughness=0.76),
        make_material("Seb_Brick_3", (0.44, 0.18, 0.14), roughness=0.85),
    ]
    ball_mat = make_material("Seb_WreckingSteel", (0.78, 0.79, 0.82), metallic=0.96, roughness=0.16)
    brass_mat = make_material("Seb_RigBrass", (0.85, 0.62, 0.28), metallic=0.94, roughness=0.22)
    cable_mat = make_material("Seb_Cable", (0.28, 0.30, 0.34), metallic=0.90, roughness=0.35)

    # Create beveled bricks.
    brick_objs = []
    for idx, meta in enumerate(data["brick_meta"]):
        hx, hy, hz = meta["h"]
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=2.0)
        for v in bm.verts:
            v.co.x *= hx
            v.co.y *= hz
            v.co.z *= hy
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.015, segments=2, affect="EDGES", clamp_overlap=True)
        mesh = bpy.data.meshes.new(f"Seb_BrickMesh_{idx}")
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"Seb_Brick_{idx:02d}", mesh)
        obj.rotation_mode = "QUATERNION"
        obj.data.materials.append(brick_mats[meta["c"] % len(brick_mats)])
        col.objects.link(obj)
        brick_objs.append(obj)

    # Wrecking ball sphere.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=float(data["ball_radius"]))
    ball = bpy.context.active_object
    ball.name = "Seb_WreckingBall"
    bpy.ops.object.shade_smooth()
    ball.data.materials.append(ball_mat)
    _link_only(ball, col)

    # Pivot mount + dynamic cable.
    piv = _to_blender_pos(data["pivot"])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.14, location=piv)
    mount = bpy.context.active_object
    mount.name = "Seb_PivotMount"
    bpy.ops.object.shade_smooth()
    mount.data.materials.append(brass_mat)
    _link_only(mount, col)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.036, depth=1.0)
    cable = bpy.context.active_object
    cable.name = "Seb_Cable"
    cable.rotation_mode = "QUATERNION"
    cable.data.materials.append(cable_mat)
    _link_only(cable, col)

    for fi, frame in enumerate(frames, start=1):
        bp = _to_blender_pos(frame["ball"])
        ball.location = bp
        ball.keyframe_insert(data_path="location", frame=fi)

        diff = bp - piv
        cable.location = (piv + bp) * 0.5
        cable.scale = (1.0, 1.0, max(0.05, diff.length))
        cable.rotation_quaternion = diff.to_track_quat("Z", "Y")
        cable.keyframe_insert(data_path="location", frame=fi)
        cable.keyframe_insert(data_path="scale", frame=fi)
        cable.keyframe_insert(data_path="rotation_quaternion", frame=fi)

        for obj, bstate in zip(brick_objs, frame["bricks"]):
            obj.location = _to_blender_pos(bstate["p"])
            obj.rotation_quaternion = _to_blender_quat(bstate["q"])
            obj.keyframe_insert(data_path="location", frame=fi)
            obj.keyframe_insert(data_path="rotation_quaternion", frame=fi)

    _add_camera((4.8, -6.2, 2.45), (0.45, 0.0, 1.05), col, lens=38.0, fstop=5.6)
    bpy.context.scene.frame_set(min(len(frames), 45))
    return f"Imported wrecking-ball ({len(brick_objs)} bricks, {len(frames)} frames)"


def _import_fabric_cut(data, col):
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)

    cloth_mat = make_material("Seb_FabricWeave", (0.76, 0.44, 0.24), roughness=0.72, coat=0.08)
    bar_mat = make_material("Seb_SupportBar", (0.78, 0.62, 0.34), metallic=0.92, roughness=0.22)
    blade_mat = make_material(
        "Seb_CutBlade",
        (0.92, 0.94, 0.98),
        metallic=0.98,
        roughness=0.08,
        emission=(0.95, 0.72, 0.36),
        emission_strength=0.45,
    )

    # Support rail across top of cloth.
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.055, depth=3.65, location=(0.0, 0.0, 2.58))
    bar = bpy.context.active_object
    bar.name = "Seb_ClothBar"
    bar.rotation_euler = (0.0, 1.5707963, 0.0)
    bar.data.materials.append(bar_mat)
    _link_only(bar, col)

    # Build one mesh object per frame toggled via hide_render/hide_viewport so tears are razor-crisp.
    mesh_objs = []
    for fi, frame in enumerate(frames, start=1):
        verts = [_to_blender_pos(v) for v in frame["verts"]]
        tris = [tuple(t) for t in frame["tris"]]
        mesh = bpy.data.meshes.new(f"Seb_ClothFrame_{fi:03d}")
        mesh.from_pydata(verts, [], tris)
        mesh.update()
        for poly in mesh.polygons:
            poly.use_smooth = True
        obj = bpy.data.objects.new(f"Seb_Cloth_{fi:03d}", mesh)
        obj.data.materials.append(cloth_mat)
        sol = obj.modifiers.new("Solidify", "SOLIDIFY")
        sol.thickness = 0.018
        col.objects.link(obj)
        mesh_objs.append(obj)

        # Visible only on its exact frame.
        obj.hide_viewport = True
        obj.hide_render = True
        obj.keyframe_insert(data_path="hide_viewport", frame=max(1, fi - 1))
        obj.keyframe_insert(data_path="hide_render", frame=max(1, fi - 1))
        obj.hide_viewport = False
        obj.hide_render = False
        obj.keyframe_insert(data_path="hide_viewport", frame=fi)
        obj.keyframe_insert(data_path="hide_render", frame=fi)
        if fi < len(frames):
            obj.hide_viewport = True
            obj.hide_render = True
            obj.keyframe_insert(data_path="hide_viewport", frame=fi + 1)
            obj.keyframe_insert(data_path="hide_render", frame=fi + 1)

    # Moving razor disc blade.
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.22, depth=0.025)
    blade = bpy.context.active_object
    blade.name = "Seb_Blade"
    blade.rotation_euler = (1.5707963, 0.0, 0.0)
    blade.data.materials.append(blade_mat)
    _link_only(blade, col)
    for fi, frame in enumerate(frames, start=1):
        blade.location = _to_blender_pos(frame["blade"])
        active = bool(frame["blade_active"])
        blade.hide_render = not active
        blade.hide_viewport = not active
        blade.keyframe_insert(data_path="location", frame=fi)
        blade.keyframe_insert(data_path="hide_render", frame=fi)
        blade.keyframe_insert(data_path="hide_viewport", frame=fi)

    _add_camera((2.4, -5.2, 2.0), (0.0, 0.0, 1.35), col, lens=44.0, fstop=5.0)
    bpy.context.scene.frame_set(min(len(frames), 44))
    return f"Imported fabric-cut ({len(frames)} torn mesh frames)"


def _import_orbits(data, col):
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)
    slug = data["slug"]
    palette = [
        ((0.92, 0.42, 0.08), (0.95, 0.44, 0.06), 0.75),
        ((0.06, 0.48, 0.88), (0.06, 0.56, 0.95), 0.65),
        ((0.86, 0.12, 0.12), (0.92, 0.16, 0.12), 0.70),
    ]

    radii = data["radii"]
    body_objs = []
    for i, r in enumerate(radii):
        bc, ec, es = palette[i % len(palette)]
        mat = make_material(f"Seb_OrbitBody_{slug}_{i}", bc, metallic=0.55, roughness=0.16, coat=0.65, emission=ec, emission_strength=es)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=24, radius=float(r))
        obj = bpy.context.active_object
        obj.name = f"Seb_Body_{i}"
        bpy.ops.object.shade_smooth()
        obj.data.materials.append(mat)
        _link_only(obj, col)
        body_objs.append(obj)

        trail_pts = [_to_blender_pos(fr["bodies"][i]) for fr in frames]
        trail_mat = make_material(f"Seb_Trail_{slug}_{i}", bc, metallic=0.65, roughness=0.22, emission=ec, emission_strength=0.42)
        _add_curve_tube(f"Seb_Trail_{i}", trail_pts, 0.022, trail_mat, col)

    for fi, frame in enumerate(frames, start=1):
        for i, obj in enumerate(body_objs):
            obj.location = _to_blender_pos(frame["bodies"][i])
            obj.keyframe_insert(data_path="location", frame=fi)

    if slug == "two-body-orbit":
        _add_camera((3.8, -6.2, 3.85), (-0.55, -0.55, -0.05), col, lens=42.0, fstop=5.6)
    else:
        _add_camera((4.0, -5.8, 3.45), (0.0, 0.0, -0.15), col, lens=40.0, fstop=5.6)
    bpy.context.scene.frame_set(min(len(frames), 96))
    return f"Imported {slug} ({len(body_objs)} bodies, {len(frames)} frames)"


def _import_water(data, col):
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)
    hx, hz = float(data["tank_half"][0]), float(data["tank_half"][1])
    pr = float(data["particle_radius"])

    water_mat = make_material(
        "Seb_WaterSphere",
        (0.08, 0.48, 0.92),
        metallic=0.08,
        roughness=0.04,
        transmission=0.72,
        ior=1.333,
        coat=0.9,
        emission=(0.06, 0.36, 0.72),
        emission_strength=0.08,
    )
    glass_mat = make_material("Seb_TankFrame", (0.58, 0.64, 0.72), metallic=0.92, roughness=0.26)
    brass_mat = make_material("Seb_PillarBrass", (0.86, 0.62, 0.28), metallic=0.94, roughness=0.18)

    # Central brass deflector pillar inside tank.
    px, _py, pz = data["pillar"]
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=float(pz), depth=1.35, location=(px, 0.0, 0.675))
    pil = bpy.context.active_object
    pil.name = "Seb_DeflectorPillar"
    bpy.ops.object.shade_smooth()
    pil.data.materials.append(brass_mat)
    _link_only(pil, col)

    # Minimal anodized metal tank rail edges (keeps clear visibility of liquid balls!).
    top_z = 2.05
    corners = [
        Vector((-hx, -hz, 0.02)), Vector((hx, -hz, 0.02)),
        Vector((hx, hz, 0.02)), Vector((-hx, hz, 0.02)),
        Vector((-hx, -hz, top_z)), Vector((hx, -hz, top_z)),
        Vector((hx, hz, top_z)), Vector((-hx, hz, top_z)),
    ]
    edges = [(0,1),(1,2),(2,3),(3,0),(4,5),(5,6),(6,7),(7,4),(0,4),(1,5),(2,6),(3,7)]
    bm = bmesh.new()
    z_axis = Vector((0.0, 0.0, 1.0))
    for a, b in edges:
        va, vb = corners[a], corners[b]
        diff = vb - va
        rot = z_axis.rotation_difference(diff.normalized()).to_matrix().to_4x4()
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=10, radius1=0.028, radius2=0.028,
            depth=diff.length, matrix=Matrix.Translation((va + vb) * 0.5) @ rot
        )
    frame_mesh = bpy.data.meshes.new("Seb_TankFrameMesh")
    bm.to_mesh(frame_mesh)
    bm.free()
    frame_obj = bpy.data.objects.new("Seb_TankFrame", frame_mesh)
    frame_obj.data.materials.append(glass_mat)
    col.objects.link(frame_obj)

    # Create shared sphere mesh datablock for all 225 liquid particles.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=pr)
    proto = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    shared_mesh = proto.data
    shared_mesh.materials.append(water_mat)
    bpy.data.objects.remove(proto, do_unlink=True)

    count = len(frames[0]["particles"])
    p_objs = []
    for i in range(count):
        obj = bpy.data.objects.new(f"Seb_Drop_{i:03d}", shared_mesh)
        col.objects.link(obj)
        p_objs.append(obj)

    for fi, frame in enumerate(frames, start=1):
        for i, pos in enumerate(frame["particles"]):
            p_objs[i].location = _to_blender_pos(pos)
            p_objs[i].keyframe_insert(data_path="location", frame=fi)

    _add_camera((3.6, -6.1, 2.55), (0.05, 0.0, 0.85), col, lens=36.0, fstop=5.6)
    bpy.context.scene.frame_set(min(len(frames), 24))
    return f"Imported water-particles ({count} liquid balls, {len(frames)} frames)"


def _import_tesseract(data, col):
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)
    mat_brass = make_material("Seb_TessBrass", (0.85, 0.62, 0.28), metallic=0.94, roughness=0.19)
    mat_ti = make_material("Seb_TessTi", (0.60, 0.63, 0.68), metallic=0.92, roughness=0.25)
    f0 = frames[0]
    verts = [_to_blender_pos(v) for v in f0["verts3"]]
    bm = bmesh.new()
    z_axis = Vector((0.0, 0.0, 1.0))
    for a, b in data["edges"]:
        va, vb = verts[a], verts[b]
        diff = vb - va
        rot = z_axis.rotation_difference(diff.normalized()).to_matrix().to_4x4()
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=12, radius1=0.04, radius2=0.04,
            depth=diff.length, matrix=Matrix.Translation((va + vb) * 0.5) @ rot
        )
    mesh = bpy.data.meshes.new("Seb_Tesseract")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Seb_Tesseract", mesh)
    obj.data.materials.append(mat_brass)
    col.objects.link(obj)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=0.42)
    core = bpy.context.active_object
    core.data.materials.append(mat_ti)
    _link_only(core, col)
    _add_camera((5.2, -5.8, 2.4), (0.0, 0.0, 0.0), col, lens=44.0, fstop=5.0)
    return "Imported euler-arnold-4d tesseract snapshot"


def _import_regge_star(data, col):
    frame = data["frames"][min(len(data["frames"]) - 1, 52)]
    pts = [_to_blender_pos(p) for p in frame["pts3"]]
    mat = make_material("Seb_ReggeBrass", (0.85, 0.62, 0.28), metallic=0.94, roughness=0.18)
    bm = bmesh.new()
    z_axis = Vector((0.0, 0.0, 1.0))
    for u, v, _fx in data["edges"]:
        va, vb = pts[u], pts[v]
        diff = vb - va
        rot = z_axis.rotation_difference(diff.normalized()).to_matrix().to_4x4()
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=10, radius1=0.032, radius2=0.032,
            depth=diff.length, matrix=Matrix.Translation((va + vb) * 0.5) @ rot
        )
    mesh = bpy.data.meshes.new("Seb_ReggeStar")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Seb_ReggeStar", mesh)
    obj.data.materials.append(mat)
    col.objects.link(obj)
    _add_camera((3.4, -4.0, 1.8), (0.0, 0.0, 0.0), col, lens=48.0, fstop=4.5)
    return "Imported regge-curvature-star snapshot"
