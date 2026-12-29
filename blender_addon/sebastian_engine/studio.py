"""Studio lighting & Cycles configuration helpers for Sebastian Engine Blender scenes."""

import bpy
from mathutils import Vector


def make_material(
    name,
    base_color,
    metallic=0.0,
    roughness=0.4,
    emission=None,
    emission_strength=0.0,
    transmission=0.0,
    ior=1.45,
    coat=0.0,
):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is None:
        return mat
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    elif "Transmission" in bsdf.inputs:
        bsdf.inputs["Transmission"].default_value = transmission
    if coat > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def aim_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def setup_observatory_studio(floor_z=0.0, world_color=(0.015, 0.017, 0.022), add_floor=True):
    """Creates a clean matte-slate studio with warm tungsten key & cool rim lighting."""
    scene = bpy.context.scene
    world = bpy.data.worlds.get("SebastianStudioWorld") or bpy.data.worlds.new("SebastianStudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (*world_color, 1.0)
        bg.inputs["Strength"].default_value = 0.8

    col = bpy.data.collections.get("Sebastian_Studio")
    if col is None:
        col = bpy.data.collections.new("Sebastian_Studio")
        scene.collection.children.link(col)
    else:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)

    if add_floor:
        bpy.ops.mesh.primitive_plane_add(size=180.0, location=(0.0, 0.0, floor_z))
        floor = bpy.context.active_object
        floor.name = "Seb_StudioFloor"
        floor.data.materials.append(
            make_material("Seb_SlateFloor", (0.042, 0.045, 0.052), metallic=0.14, roughness=0.52)
        )
        _move_to_col(floor, col)

    lights = [
        ("Seb_KeyLight", (6.5, -6.0, 7.2), 820.0, 4.8, (1.0, 0.90, 0.76)),
        ("Seb_RimLight", (-6.8, 5.8, 4.8), 520.0, 5.4, (0.74, 0.86, 1.0)),
        ("Seb_TopFill", (0.0, -1.5, 9.0), 160.0, 7.0, (0.94, 0.96, 1.0)),
    ]
    for name, loc, energy, size, color in lights:
        bpy.ops.object.light_add(type="AREA", location=loc)
        lt = bpy.context.active_object
        lt.name = name
        lt.data.energy = energy
        lt.data.size = size
        lt.data.color = color
        aim_at(lt, (0.0, 0.0, max(0.0, floor_z + 1.0)))
        _move_to_col(lt, col)

    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        scene.view_settings.view_transform = "Filmic"
        scene.view_settings.look = "Medium High Contrast"
    scene.view_settings.exposure = 0.25


def configure_cycles(width=1280, height=720, samples=48):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 5
    try:
        scene.cycles.use_denoising = True
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        scene.cycles.use_denoising = False
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"


def _move_to_col(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
