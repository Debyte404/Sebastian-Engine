bl_info = {
    "name": "Sebastian Engine",
    "author": "Ankit Chetri (Debyte404)",
    "version": (0, 2, 0),
    "blender": (4, 0, 0),
    "location": "View3D > Sidebar (N) > Sebastian",
    "description": "Import and simulate Sebastian Engine physics demos (wrecking ball, fabric cuts, 2/3-body orbits, SPH water particles, 4D GA, Regge spacetime) directly in Blender Cycles.",
    "category": "Physics",
}

import os
import subprocess
import tempfile
import bpy
from bpy.props import BoolProperty, EnumProperty, StringProperty

from .importer import import_demo_json
from .studio import configure_cycles, setup_observatory_studio


SCENE_ITEMS = [
    ("wrecking-ball", "Wrecking Ball vs Brick Wall", "Pendulum steel ball shattering a 33-brick wall"),
    ("fabric-cut", "Fabric Simulation with Cuts", "Pinned cloth sliced open by a moving razor blade"),
    ("two-body-orbit", "Two-Body Binary Orbit", "Mutual gravity with symplectic splitting"),
    ("three-body", "Three-Body Problem", "Braided gravitational figure-eight chaos"),
    ("water-particles", "Water Particle Liquid", "225 SPH water balls crashing around a brass pillar"),
    ("euler-arnold-4d", "4D Euler-Arnold Tesseract", "Asymmetric 6-plane so(4) rigid body"),
    ("regge-curvature-star", "Regge 4-Simplex Star", "Coordinate-free curvature & loop holonomy"),
]


class SebastianProperties(bpy.types.PropertyGroup):
    cli_path: StringProperty(
        name="Engine CLI",
        description="Path to sebastian-app.exe (Windows) or sebastian-app binary",
        subtype="FILE_PATH",
        default="sebastian-app",
    )
    scene_choice: EnumProperty(
        name="Scene Demo",
        description="Select a Sebastian Engine physics simulation to run and import",
        items=SCENE_ITEMS,
        default="wrecking-ball",
    )
    json_path: StringProperty(
        name="Demo JSON",
        description="Path to an exported Sebastian Engine .json demo file",
        subtype="FILE_PATH",
        default="",
    )
    clear_previous: BoolProperty(
        name="Clear Previous",
        description="Remove previous Sebastian_Sim objects before importing",
        default=True,
    )
    add_studio: BoolProperty(
        name="Setup Studio Lighting",
        description="Apply matte slate floor, tungsten key light, rim light, and AgX Cycles settings",
        default=True,
    )


class SEBASTIAN_OT_setup_studio(bpy.types.Operator):
    bl_idname = "sebastian.setup_studio"
    bl_label = "Apply Studio Lighting"
    bl_description = "Set up matte slate studio lighting and Cycles AgX tone mapping"

    def execute(self, context):
        setup_observatory_studio(floor_z=0.0, add_floor=True)
        configure_cycles(width=1280, height=720, samples=48)
        self.report({"INFO"}, "Sebastian Engine Cycles studio ready.")
        return {"FINISHED"}


class SEBASTIAN_OT_import_json(bpy.types.Operator):
    bl_idname = "sebastian.import_json"
    bl_label = "Import Demo JSON"
    bl_description = "Import a pre-exported Sebastian Engine .json simulation file"

    def execute(self, context):
        props = context.scene.sebastian_props
        path = bpy.path.abspath(props.json_path)
        if not path or not os.path.isfile(path):
            self.report({"ERROR"}, f"Demo JSON not found: {path}")
            return {"CANCELLED"}
        try:
            msg = import_demo_json(path, clear_previous=props.clear_previous)
            if props.add_studio:
                setup_observatory_studio(floor_z=0.0, add_floor=True)
                configure_cycles(width=1280, height=720, samples=48)
            self.report({"INFO"}, msg)
            return {"FINISHED"}
        except Exception as exc:
            self.report({"ERROR"}, f"Import failed: {exc}")
            return {"CANCELLED"}


class SEBASTIAN_OT_run_and_import(bpy.types.Operator):
    bl_idname = "sebastian.run_and_import"
    bl_label = "Simulate & Import"
    bl_description = "Run sebastian-app --export-scene and import the animated physics scene into Blender"

    def execute(self, context):
        props = context.scene.sebastian_props
        cli = bpy.path.abspath(props.cli_path) if props.cli_path else "sebastian-app"
        tmp_json = os.path.join(tempfile.gettempdir(), f"sebastian_{props.scene_choice}.json")
        try:
            subprocess.run(
                [cli, "--export-scene", props.scene_choice, tmp_json],
                check=True,
                capture_output=True,
                text=True,
            )
            msg = import_demo_json(tmp_json, clear_previous=props.clear_previous)
            if props.add_studio:
                floor_z = -1.6 if props.scene_choice in ("two-body-orbit", "three-body", "euler-arnold-4d", "regge-curvature-star") else 0.0
                setup_observatory_studio(floor_z=floor_z, add_floor=True)
                configure_cycles(width=1280, height=720, samples=48)
            self.report({"INFO"}, msg)
            return {"FINISHED"}
        except Exception as exc:
            self.report({"ERROR"}, f"Engine run failed: {exc}")
            return {"CANCELLED"}


class SEBASTIAN_PT_panel(bpy.types.Panel):
    bl_label = "Sebastian Engine"
    bl_idname = "SEBASTIAN_PT_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Sebastian"

    def draw(self, context):
        layout = self.layout
        props = context.scene.sebastian_props

        box = layout.box()
        box.label(text="Run Engine Simulation", icon="PHYSICS")
        box.prop(props, "cli_path")
        box.prop(props, "scene_choice")
        box.prop(props, "clear_previous")
        box.prop(props, "add_studio")
        box.operator("sebastian.run_and_import", icon="PLAY")

        box2 = layout.box()
        box2.label(text="Import Exported JSON", icon="IMPORT")
        box2.prop(props, "json_path")
        box2.operator("sebastian.import_json", icon="FILE_BLEND")

        layout.separator()
        layout.operator("sebastian.setup_studio", icon="LIGHT_AREA")


CLASSES = (
    SebastianProperties,
    SEBASTIAN_OT_setup_studio,
    SEBASTIAN_OT_import_json,
    SEBASTIAN_OT_run_and_import,
    SEBASTIAN_PT_panel,
)


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.sebastian_props = bpy.props.PointerProperty(type=SebastianProperties)


def unregister():
    del bpy.types.Scene.sebastian_props
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
