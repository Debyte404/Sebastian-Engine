"""Cinema-grade Blender 4.0+ Cycles renderer for Sebastian Engine demos.

Upgrades over v2:
- Curved studio cyclorama sweep (no harsh black horizon band)
- Procedural materials: brushed metal, masonry brick micro-bump, anodized slate
- Fabric cut styled with crisp white structural/shear springs, vivid red joint spheres,
  and deep teal-emerald woven cloth panels (clear visual understanding of the mesh & tear)
- Full animated Cycles loops for ALL 5 classic demos (including two-body-orbit & three-body!)
- Blender Compositor color grading: subtle fog-glow glare, teal/amber lift-gamma-gain,
  gentle vignette, and AgX Medium High Contrast
- Smooth 30 fps H.264 yuv420p encoding (+faststart, crf 18) with optional FFmpeg minterpolate

Usage:
    blender --background --python scripts/render_blender_v3.py -- --mode bench
    blender --background --python scripts/render_blender_v3.py -- --mode stills --samples 48
    blender --background --python scripts/render_blender_v3.py -- --mode anim --samples 20
"""

import json
import math
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "site" / "data" / "demos"
OUT_DIR = ROOT / "site" / "media"


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    mode = "stills"
    samples = 36
    only = None
    if "--mode" in argv:
        mode = argv[argv.index("--mode") + 1]
    if "--samples" in argv:
        samples = int(argv[argv.index("--samples") + 1])
    if "--only" in argv:
        only = set(argv[argv.index("--only") + 1].split(","))
    return mode, samples, only


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def to_bpos(p):
    return Vector((float(p[0]), -float(p[2]), float(p[1])))


def to_bquat(q):
    return Quaternion((float(q[0]), float(q[1]), -float(q[3]), float(q[2])))


def aim_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def configure_cycles(width, height, samples, use_denoise=True):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 5
    scene.cycles.transparent_max_bounces = 4
    try:
        scene.cycles.use_denoising = use_denoise
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        scene.cycles.use_denoising = False
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.use_persistent_data = True
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        scene.view_settings.view_transform = "Filmic"
        scene.view_settings.look = "Medium High Contrast"
    scene.view_settings.exposure = 0.15


def setup_compositor(glare_threshold=1.35, glare_mix=-0.72, vignette_strength=0.18, cool_shadows=True):
    """Adds subtle cinematic glare + lift/gamma/gain color grading + soft vignette."""
    scene = bpy.context.scene
    scene.use_nodes = True
    tree = scene.node_tree
    tree.nodes.clear()

    rl = tree.nodes.new("CompositorNodeRLayers")
    glare = tree.nodes.new("CompositorNodeGlare")
    glare.glare_type = "FOG_GLOW"
    glare.quality = "HIGH"
    glare.threshold = glare_threshold
    glare.size = 7
    glare.mix = glare_mix

    cb = tree.nodes.new("CompositorNodeColorBalance")
    cb.correction_method = "LIFT_GAMMA_GAIN"
    if cool_shadows:
        cb.lift = (0.97, 0.99, 1.03)   # crisp cool-slate shadow depth
        cb.gamma = (1.00, 1.00, 1.01)
        cb.gain = (1.05, 1.01, 0.96)   # warm golden studio highlights
    else:
        cb.lift = (0.96, 0.98, 1.05)   # deep indigo cosmic void
        cb.gamma = (1.02, 1.02, 1.04)
        cb.gain = (1.04, 1.02, 1.02)

    # Gentle radial vignette via Ellipse Mask + Blur + Multiply Mix.
    mask = tree.nodes.new("CompositorNodeEllipseMask")
    mask.width = 0.92
    mask.height = 0.92
    blur = tree.nodes.new("CompositorNodeBlur")
    blur.filter_type = "FAST_GAUSS"
    blur.use_relative = True
    blur.factor_x = 18.0
    blur.factor_y = 22.0
    inv = tree.nodes.new("CompositorNodeMath")
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    mul = tree.nodes.new("CompositorNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = vignette_strength
    sub = tree.nodes.new("CompositorNodeMath")
    sub.operation = "SUBTRACT"
    sub.inputs[0].default_value = 1.0

    mix = tree.nodes.new("CompositorNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1.0

    comp = tree.nodes.new("CompositorNodeComposite")

    links = tree.links
    links.new(rl.outputs["Image"], glare.inputs["Image"])
    links.new(glare.outputs["Image"], cb.inputs["Image"])
    links.new(mask.outputs["Mask"], blur.inputs["Image"])
    links.new(blur.outputs["Image"], inv.inputs[1])
    links.new(inv.outputs["Value"], mul.inputs[0])
    links.new(mul.outputs["Value"], sub.inputs[1])
    links.new(cb.outputs["Image"], mix.inputs[1])
    links.new(sub.outputs["Value"], mix.inputs[2])
    links.new(mix.outputs["Image"], comp.inputs["Image"])


def make_procedural_slate(name="Seb_CycloramaMat", base=(0.045, 0.052, 0.064), rough=0.46, bump_strength=0.05):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.22

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 18.0
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.65
    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (max(0.15, rough - 0.14),) * 3 + (1.0,)
    ramp.color_ramp.elements[1].position = 0.80
    ramp.color_ramp.elements[1].color = (min(0.9, rough + 0.16),) * 3 + (1.0,)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_brick_material(name, base_rgb, rough=0.72):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = rough
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.05

    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 14.0
    noise.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.22
    ramp.color_ramp.elements[0].color = (base_rgb[0] * 0.72, base_rgb[1] * 0.70, base_rgb[2] * 0.68, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (min(1.0, base_rgb[0] * 1.18), min(1.0, base_rgb[1] * 1.15), min(1.0, base_rgb[2] * 1.12), 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.015
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_mat(name, base_color, metallic=0.0, roughness=0.35, emission=None, emission_strength=0.0, transmission=0.0, ior=1.45, coat=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    if coat > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_cyclorama(floor_z=0.0, width=62.0, back_y=13.5, radius=5.2, height=15.0):
    """Smooth curved studio sweep so there is never a harsh black horizon seam."""
    bm = bmesh.new()
    profile = []
    # Floor forward section
    for y in (-16.0, -6.0, 0.0, back_y - radius):
        profile.append((y, floor_z))
    # Smooth quarter-circle curve upward
    segs = 14
    for i in range(1, segs + 1):
        ang = -math.pi * 0.5 + (i / segs) * (math.pi * 0.5)
        y = (back_y - radius) + math.cos(ang) * radius
        z = (floor_z + radius) + math.sin(ang) * radius
        profile.append((y, z))
    profile.append((back_y, floor_z + height))

    hw = width * 0.5
    rows = []
    for y, z in profile:
        v_left = bm.verts.new((-hw, y, z))
        v_right = bm.verts.new((hw, y, z))
        rows.append((v_left, v_right))
    for i in range(len(rows) - 1):
        a0, a1 = rows[i]
        b0, b1 = rows[i + 1]
        bm.faces.new((a0, a1, b1, b0))

    mesh = bpy.data.meshes.new("Seb_CycloramaMesh")
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new("Seb_Cyclorama", mesh)
    obj.data.materials.append(make_procedural_slate())
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_area_light(name, loc, target, energy, size, color):
    bpy.ops.object.light_add(type="AREA", location=loc)
    lt = bpy.context.active_object
    lt.name = name
    lt.data.energy = energy
    lt.data.size = size
    lt.data.color = color
    aim_at(lt, target)
    return lt


def setup_world(color=(0.015, 0.020, 0.030), strength=0.75):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("SebV3World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*color, 1.0)
    bg.inputs["Strength"].default_value = strength


def add_cosmic_world():
    scene = bpy.context.scene
    world = bpy.data.worlds.new("SebCosmicWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    bg.inputs["Strength"].default_value = 1.0

    tc = nt.nodes.new("ShaderNodeTexCoord")
    # Subtle nebula gradient + crisp pinprick stars
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    grad = nt.nodes.new("ShaderNodeValToRGB")
    grad.color_ramp.elements[0].position = 0.0
    grad.color_ramp.elements[0].color = (0.008, 0.012, 0.026, 1.0)
    grad.color_ramp.elements[1].position = 0.72
    grad.color_ramp.elements[1].color = (0.018, 0.032, 0.056, 1.0)
    nt.links.new(sep.outputs["Z"], grad.inputs["Fac"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 260.0
    nt.links.new(tc.outputs["Generated"], vor.inputs["Vector"])
    star_ramp = nt.nodes.new("ShaderNodeValToRGB")
    star_ramp.color_ramp.elements[0].position = 0.0
    star_ramp.color_ramp.elements[0].color = (0.95, 0.96, 1.0, 1.0)
    star_ramp.color_ramp.elements[1].position = 0.055
    star_ramp.color_ramp.elements[1].color = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(vor.outputs["Distance"], star_ramp.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "ADD"
    mix.inputs["Factor"].default_value = 0.75
    nt.links.new(grad.outputs["Color"], mix.inputs["A"])
    nt.links.new(star_ramp.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bg.inputs["Color"])


def add_camera(loc, target, lens=38.0, fstop=4.5):
    bpy.ops.object.camera_add(location=loc)
    cam = bpy.context.active_object
    cam.data.lens = lens
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (Vector(loc) - Vector(target)).length
    cam.data.dof.aperture_fstop = fstop
    aim_at(cam, target)
    bpy.context.scene.camera = cam
    return cam


def add_strut_mesh(name, pts, edges, radius, mat):
    bm = bmesh.new()
    z_axis = Vector((0.0, 0.0, 1.0))
    for a, b in edges:
        va, vb = pts[a], pts[b]
        diff = vb - va
        ln = diff.length
        if ln < 1e-4:
            continue
        rot = z_axis.rotation_difference(diff.normalized()).to_matrix().to_4x4()
        bmesh.ops.create_cone(
            bm,
            cap_ends=False,
            segments=8,
            radius1=radius,
            radius2=radius,
            depth=ln,
            matrix=Matrix.Translation((va + vb) * 0.5) @ rot,
        )
    mesh = bpy.data.meshes.new(name + "_m")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_node_spheres(name, pts, radius, mat):
    bm = bmesh.new()
    for p in pts:
        bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=radius, matrix=Matrix.Translation(p))
    mesh = bpy.data.meshes.new(name + "_m")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_curve_tube(name, points, radius, mat):
    curve = bpy.data.curves.new(name + "_c", type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 5
    curve.resolution_u = 8
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.points[i].co = (pt.x, pt.y, pt.z, 1.0)
    obj = bpy.data.objects.new(name, curve)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# ---------------- SCENE BUILDERS ---------------- #

def build_wrecking_ball():
    reset_scene()
    data = json.loads((DATA_DIR / "wrecking-ball.json").read_text())
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)

    setup_world((0.015, 0.020, 0.028), 0.72)
    add_cyclorama(floor_z=0.0, back_y=11.0, radius=5.0)
    # Cinematic teal & tungsten 3-point rig
    add_area_light("Key", (6.2, -5.8, 6.4), (0.6, 0.0, 1.0), 920.0, 4.2, (1.0, 0.87, 0.70))
    add_area_light("Rim", (-6.2, 5.2, 4.6), (0.4, 0.0, 1.0), 680.0, 5.2, (0.56, 0.82, 1.0))
    add_area_light("Fill", (-4.6, -4.4, 3.2), (0.4, 0.0, 1.0), 190.0, 4.5, (0.66, 0.80, 0.98))

    brick_mats = [
        make_brick_material("Brick0", (0.66, 0.24, 0.14), 0.70),
        make_brick_material("Brick1", (0.56, 0.19, 0.12), 0.76),
        make_brick_material("Brick2", (0.72, 0.29, 0.16), 0.68),
        make_brick_material("Brick3", (0.48, 0.17, 0.12), 0.80),
    ]
    ball_mat = make_mat("ChromeBall", (0.86, 0.88, 0.92), metallic=0.98, roughness=0.11, coat=0.4)
    brass_mat = make_mat("PivotBrass", (0.88, 0.62, 0.24), metallic=0.95, roughness=0.18)
    cable_mat = make_mat("CableSteel", (0.34, 0.38, 0.44), metallic=0.92, roughness=0.28)

    bricks = []
    for idx, meta in enumerate(data["brick_meta"]):
        hx, hy, hz = meta["h"]
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=2.0)
        for v in bm.verts:
            v.co.x *= hx
            v.co.y *= hz
            v.co.z *= hy
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.016, segments=2, affect="EDGES", clamp_overlap=True)
        mesh = bpy.data.meshes.new(f"BM_{idx}")
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"Brick_{idx:02d}", mesh)
        obj.rotation_mode = "QUATERNION"
        obj.data.materials.append(brick_mats[meta["c"] % len(brick_mats)])
        bpy.context.scene.collection.objects.link(obj)
        bricks.append(obj)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=float(data["ball_radius"]))
    ball = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    ball.data.materials.append(ball_mat)

    piv = to_bpos(data["pivot"])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.14, location=piv)
    mount = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    mount.data.materials.append(brass_mat)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.036, depth=1.0)
    cable = bpy.context.active_object
    cable.rotation_mode = "QUATERNION"
    cable.data.materials.append(cable_mat)

    for fi, fr in enumerate(frames, start=1):
        bp = to_bpos(fr["ball"])
        ball.location = bp
        ball.keyframe_insert("location", frame=fi)
        diff = bp - piv
        cable.location = (piv + bp) * 0.5
        cable.scale = (1.0, 1.0, max(0.05, diff.length))
        cable.rotation_quaternion = diff.to_track_quat("Z", "Y")
        cable.keyframe_insert("location", frame=fi)
        cable.keyframe_insert("scale", frame=fi)
        cable.keyframe_insert("rotation_quaternion", frame=fi)
        for obj, bs in zip(bricks, fr["bricks"]):
            obj.location = to_bpos(bs["p"])
            obj.rotation_quaternion = to_bquat(bs["q"])
            obj.keyframe_insert("location", frame=fi)
            obj.keyframe_insert("rotation_quaternion", frame=fi)

    cam = add_camera((4.9, -6.4, 2.3), (0.65, 0.0, 1.02), lens=38.0, fstop=5.0)
    setup_compositor(glare_threshold=1.25, glare_mix=-0.70, vignette_strength=0.18, cool_shadows=True)
    return data, cam


def build_fabric_cut():
    """Renders fabric cut matching the user's reference: rich teal panels + crisp white
    structural/shear spring rods + glowing red joint spheres sliced by a gleaming rotary blade."""
    reset_scene()
    data = json.loads((DATA_DIR / "fabric-cut.json").read_text())
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)

    setup_world((0.012, 0.020, 0.028), 0.72)
    add_cyclorama(floor_z=0.0, back_y=10.5, radius=4.8)
    add_area_light("Key", (5.0, -5.2, 5.8), (0.0, 0.0, 1.35), 760.0, 4.4, (0.96, 0.94, 0.90))
    add_area_light("TealRim", (-5.5, 4.8, 3.8), (0.0, 0.0, 1.35), 540.0, 5.0, (0.48, 0.88, 0.96))
    add_area_light("WarmBack", (2.8, 4.4, 2.6), (0.0, 0.0, 1.35), 260.0, 3.6, (1.0, 0.76, 0.54))

    cloth_mat = make_mat("TealFabric", (0.025, 0.44, 0.45), metallic=0.12, roughness=0.44, coat=0.18)
    strut_mat = make_mat("WhiteSpring", (0.92, 0.95, 0.98), metallic=0.15, roughness=0.28, emission=(0.82, 0.92, 0.96), emission_strength=0.18)
    joint_mat = make_mat("RedJoint", (0.94, 0.14, 0.12), metallic=0.28, roughness=0.20, emission=(0.98, 0.16, 0.12), emission_strength=0.55)
    bar_mat = make_mat("BrassRail", (0.86, 0.62, 0.24), metallic=0.95, roughness=0.18)
    blade_mat = make_mat("SawSteel", (0.82, 0.88, 0.94), metallic=0.98, roughness=0.09, emission=(0.98, 0.60, 0.18), emission_strength=0.22)

    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.055, depth=3.68, location=(0.0, 0.0, 2.58))
    bar = bpy.context.active_object
    bar.rotation_euler = (0.0, math.pi * 0.5, 0.0)
    bar.data.materials.append(bar_mat)

    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=0.22, depth=0.026)
    blade = bpy.context.active_object
    blade.rotation_euler = (math.pi * 0.5, 0.0, 0.0)
    blade.data.materials.append(blade_mat)

    cam = add_camera((2.65, -5.75, 2.05), (0.0, 0.0, 1.25), lens=36.0, fstop=5.0)
    setup_compositor(glare_threshold=1.10, glare_mix=-0.62, vignette_strength=0.18, cool_shadows=True)
    return data, cam, (cloth_mat, strut_mat, joint_mat, blade)


def rebuild_fabric_frame(fr, mats, prev_group):
    cloth_mat, strut_mat, joint_mat, blade = mats
    for obj in prev_group:
        bpy.data.objects.remove(obj, do_unlink=True)
    pts = [to_bpos(v) for v in fr["verts"]]
    tris = [tuple(t) for t in fr["tris"]]

    mesh = bpy.data.meshes.new("CF_m")
    mesh.from_pydata(pts, [], tris)
    mesh.update()
    for p in mesh.polygons:
        p.use_smooth = False
    cloth = bpy.data.objects.new("CF_obj", mesh)
    cloth.data.materials.append(cloth_mat)
    sol = cloth.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.010
    bpy.context.scene.collection.objects.link(cloth)

    edge_set = set()
    for a, b, c in tris:
        for u, v in ((a, b), (b, c), (c, a)):
            edge_set.add((u, v) if u < v else (v, u))
    struts = add_strut_mesh("CF_struts", pts, list(edge_set), 0.011, strut_mat)
    joints = add_node_spheres("CF_joints", pts, 0.032, joint_mat)

    blade.location = to_bpos(fr["blade"])
    blade.hide_render = not bool(fr["blade_active"])
    return [cloth, struts, joints]


def build_water():
    reset_scene()
    data = json.loads((DATA_DIR / "water-particles.json").read_text())
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)

    setup_world((0.012, 0.020, 0.032), 0.78)
    add_cyclorama(floor_z=0.0, back_y=9.8, radius=4.5)
    add_area_light("Key", (5.0, -5.0, 5.8), (0.0, 0.0, 0.65), 760.0, 4.2, (0.98, 0.90, 0.76))
    add_area_light("AquaBack", (-2.4, 4.6, 3.6), (-0.1, 0.0, 0.65), 720.0, 4.8, (0.48, 0.86, 1.0))
    add_area_light("RimLeft", (-5.8, -2.5, 3.4), (0.0, 0.0, 0.65), 340.0, 4.0, (0.62, 0.88, 1.0))

    hx, hz = float(data["tank_half"][0]), float(data["tank_half"][1])
    pr = float(data["particle_radius"])
    water_mat = make_mat(
        "WaterSapphire", (0.05, 0.50, 0.95), metallic=0.06, roughness=0.03,
        transmission=0.76, ior=1.333, coat=1.0, emission=(0.04, 0.34, 0.70), emission_strength=0.14
    )
    frame_mat = make_mat("TankRail", (0.62, 0.68, 0.76), metallic=0.94, roughness=0.22)
    brass_mat = make_mat("BrassPillar", (0.90, 0.64, 0.24), metallic=0.96, roughness=0.16)

    px, _py, pz = data["pillar"]
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=float(pz), depth=1.35, location=(px, 0.0, 0.675))
    pil = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    pil.data.materials.append(brass_mat)

    top_z = 2.05
    corners = [
        Vector((-hx, -hz, 0.025)), Vector((hx, -hz, 0.025)), Vector((hx, hz, 0.025)), Vector((-hx, hz, 0.025)),
        Vector((-hx, -hz, top_z)), Vector((hx, -hz, top_z)), Vector((hx, hz, top_z)), Vector((-hx, hz, top_z)),
    ]
    edges = [(0,1),(1,2),(2,3),(3,0),(4,5),(5,6),(6,7),(7,4),(0,4),(1,5),(2,6),(3,7)]
    add_strut_mesh("TankFrame", corners, edges, 0.026, frame_mat)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=pr)
    proto = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    shared = proto.data
    shared.materials.append(water_mat)
    bpy.data.objects.remove(proto, do_unlink=True)

    p_objs = []
    for i in range(len(frames[0]["particles"])):
        obj = bpy.data.objects.new(f"Drop_{i:03d}", shared)
        bpy.context.scene.collection.objects.link(obj)
        p_objs.append(obj)
    for fi, fr in enumerate(frames, start=1):
        for i, pos in enumerate(fr["particles"]):
            p_objs[i].location = to_bpos(pos)
            p_objs[i].keyframe_insert("location", frame=fi)

    cam = add_camera((3.5, -5.9, 2.45), (0.05, 0.0, 0.80), lens=36.0, fstop=5.0)
    setup_compositor(glare_threshold=1.15, glare_mix=-0.66, vignette_strength=0.16, cool_shadows=True)
    return data, cam


def build_orbits(slug):
    reset_scene()
    data = json.loads((DATA_DIR / f"{slug}.json").read_text())
    frames = data["frames"]
    bpy.context.scene.frame_end = len(frames)

    add_cosmic_world()
    add_area_light("Key", (6.0, -5.5, 6.5), (0.0, 0.0, 0.0), 420.0, 5.0, (1.0, 0.90, 0.78))
    add_area_light("Rim", (-6.5, 5.0, 4.5), (0.0, 0.0, 0.0), 320.0, 5.0, (0.50, 0.78, 1.0))

    # Subtle glowing barycenter ring plane so depth & 3D orbit tilt read instantly.
    bpy.ops.mesh.primitive_torus_add(major_segments=64, minor_segments=10, major_radius=2.6, minor_radius=0.008, location=(0.0, 0.0, -1.2))
    ring = bpy.context.active_object
    ring.data.materials.append(make_mat("RefRing", (0.28, 0.42, 0.62), metallic=0.5, roughness=0.4, emission=(0.24, 0.48, 0.80), emission_strength=0.35))

    palette = [
        ((1.0, 0.44, 0.06), (1.0, 0.40, 0.05), 1.45),   # Solar amber star
        ((0.05, 0.48, 0.98), (0.06, 0.56, 1.0), 1.25),   # Ice-sapphire planet
        ((0.96, 0.12, 0.14), (0.98, 0.12, 0.16), 1.35),   # Ruby-coral body
    ]

    radii = data["radii"]
    bodies = []
    for i, r in enumerate(radii):
        bc, ec, es = palette[i % len(palette)]
        mat = make_mat(f"Body_{i}", bc, metallic=0.35, roughness=0.12, coat=0.9, emission=ec, emission_strength=es)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=24, radius=float(r))
        obj = bpy.context.active_object
        bpy.ops.object.shade_smooth()
        obj.data.materials.append(mat)
        bodies.append(obj)

        trail_mat = make_mat(f"Trail_{i}", bc, metallic=0.2, roughness=0.25, emission=ec, emission_strength=1.05)
        all_pts = [to_bpos(fr["bodies"][i]) for fr in frames]
        add_curve_tube(f"OrbitTrail_{i}", all_pts, 0.022, trail_mat)

    for fi, fr in enumerate(frames, start=1):
        for i, obj in enumerate(bodies):
            obj.location = to_bpos(fr["bodies"][i])
            obj.keyframe_insert("location", frame=fi)

    if slug == "two-body-orbit":
        cam = add_camera((3.9, -6.4, 3.85), (-0.55, -0.55, -0.10), lens=40.0, fstop=5.6)
    else:
        cam = add_camera((4.1, -6.0, 3.35), (0.0, 0.0, -0.12), lens=38.0, fstop=5.6)
    setup_compositor(glare_threshold=0.75, glare_mix=-0.38, vignette_strength=0.22, cool_shadows=False)
    return data, cam


# ---------------- ENCODING ---------------- #

def encode_smooth_mp4(frame_dir: Path, out_mp4: Path, src_fps=14, out_fps=30):
    vf = f"minterpolate=fps={out_fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,unsharp=3:3:0.3"
    subprocess.run(
        [
            "ffmpeg", "-y", "-framerate", str(src_fps),
            "-i", str(frame_dir / "frame_%03d.png"),
            "-vf", vf,
            "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", "-crf", "22", "-preset", "medium",
            str(out_mp4),
        ],
        check=True,
    )
    for p in frame_dir.glob("*.png"):
        p.unlink()
    frame_dir.rmdir()


def render_still_and_clip(slug, samples, mode, only):
    if only and slug not in only:
        return
    if slug == "wrecking-ball":
        data, cam = build_wrecking_ball()
        still_frame = 46
        anim_frames = list(range(24, 80, 2))  # 28 frames
        src_fps = 14
    elif slug == "fabric-cut":
        data, cam, mats = build_fabric_cut()
        still_frame = 46
        anim_frames = list(range(12, 72, 2))  # 30 frames
        src_fps = 14
    elif slug == "water-particles":
        data, cam = build_water()
        still_frame = 22
        anim_frames = list(range(2, 54, 2))   # 26 frames
        src_fps = 14
    elif slug == "two-body-orbit":
        data, cam = build_orbits("two-body-orbit")
        still_frame = 96
        anim_frames = list(range(1, len(data["frames"]) + 1, 5))  # 28 frames
        src_fps = 14
    elif slug == "three-body":
        data, cam = build_orbits("three-body")
        still_frame = 118
        anim_frames = list(range(1, len(data["frames"]) + 1, 6))  # 30 frames
        src_fps = 14
    else:
        return

    if mode in ("stills", "bench"):
        w, h = (960, 540) if mode == "bench" else (1280, 720)
        configure_cycles(w, h, samples)
        if slug == "fabric-cut":
            rebuild_fabric_frame(data["frames"][still_frame - 1], mats, [])
        else:
            bpy.context.scene.frame_set(still_frame)
        out = OUT_DIR / f"demo-{slug}.png"
        bpy.context.scene.render.filepath = str(out)
        bpy.ops.render.render(write_still=True)
        print(f"STILL DONE: {out}", flush=True)

    if mode == "anim":
        configure_cycles(854, 480, samples)
        fdir = OUT_DIR / f"_frames_v3_{slug}"
        fdir.mkdir(parents=True, exist_ok=True)
        prev_group = []
        base_loc = cam.location.copy()
        for i, fnum in enumerate(anim_frames):
            # Subtle cinema camera dolly-arc parallax for rich depth perception
            t = (i / max(1, len(anim_frames) - 1)) - 0.5
            ang = t * (0.36 if slug in ("two-body-orbit", "three-body") else 0.16)
            ca, sa = math.cos(ang), math.sin(ang)
            cam.location = Vector((base_loc.x * ca - base_loc.y * sa, base_loc.x * sa + base_loc.y * ca, base_loc.z))
            target = (0.55, 0.0, 1.0) if slug == "wrecking-ball" else (0.0, 0.0, 1.25) if slug == "fabric-cut" else (0.05, 0.0, 0.80) if slug == "water-particles" else (-0.55, -0.55, -0.10) if slug == "two-body-orbit" else (0.0, 0.0, -0.12)
            aim_at(cam, target)
            if slug == "fabric-cut":
                prev_group = rebuild_fabric_frame(data["frames"][fnum - 1], mats, prev_group)
            else:
                bpy.context.scene.frame_set(fnum)
            bpy.context.scene.render.filepath = str(fdir / f"frame_{i:03d}.png")
            bpy.ops.render.render(write_still=True)
        out_mp4 = OUT_DIR / f"{slug}.mp4"
        encode_smooth_mp4(fdir, out_mp4, src_fps=src_fps, out_fps=30)
        print(f"ANIM DONE: {out_mp4}", flush=True)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    mode, samples, only = parse_args()
    slugs = ["wrecking-ball", "fabric-cut", "water-particles", "two-body-orbit", "three-body"]
    for slug in slugs:
        render_still_and_clip(slug, samples, mode, only)
    print("V3 COMPLETE", flush=True)


if __name__ == "__main__":
    main()
