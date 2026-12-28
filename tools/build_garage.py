"""Export the edited Blender source, keeping preview scenery out of the game."""
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "resources/garage/codepark-garage.blend"
GLB = ROOT / "assets/environment/codepark-garage.glb"


def select(parts):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]


def export_ivy(garden):
    # The packed PNG is a linear multiplier. The untextured stems and pollen
    # share this draw call and sample a neutral swatch in the unused corner.
    nodes = garden.data.materials[1].node_tree.nodes
    image = next(n.image for n in nodes if n.type == 'TEX_IMAGE')
    gain = next(n.inputs['Scale'].default_value for n in nodes
                if n.type == 'VECT_MATH' and n.operation == 'SCALE')
    width, height = image.size
    pixels = np.empty((height, width, 4), dtype=np.float32)
    image.pixels.foreach_get(pixels.ravel())
    pixels[:, :, :3] *= gain / 2
    pixels[:24, :24, :3] = .5
    image.pixels.foreach_set(pixels.ravel())
    image.filepath_raw = str(GLB.with_name("garage-ivy.png"))
    image.file_format = 'PNG'
    image.save()
    uv = garden.data.uv_layers.active.data
    for f in garden.data.polygons:
        if f.material_index == 0:
            for i in f.loop_indices:
                uv[i].uv = (12 / width, 12 / height)


def bake_paint(parts):
    # Bake albedo only. Daylight, shadow bands and headlights stay dynamic.
    select(parts)
    for obj in parts:
        obj.data.uv_layers.new(name="GaragePaint")
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(island_margin=.0018, margin_method='FRACTION',
                             rotate_method='AXIS_ALIGNED', angle_limit=1.15)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Bake the variation around neutral grey, leaving the base pigment on
    # vertices. This keeps the colours apart at the edges of distant mip levels.
    image = bpy.data.images.new("GaragePaint", width=2048, height=2048, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.generated_color = (.5, .5, .5, 1)
    for obj in parts:
        obj["bakedPaint"] = True
        nt = obj.active_material.node_tree
        pigment = next(n for n in nt.nodes if n.type == 'VERTEX_COLOR')
        for link in list(pigment.outputs['Color'].links):
            link.to_socket.default_value = (.5, .5, .5, 1)
            nt.links.remove(link)
        bsdf = nt.nodes.get("Principled BSDF")
        emission = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(bsdf.inputs["Base Color"].links[0].from_socket, emission.inputs["Color"])
        nt.links.new(emission.outputs[0], nt.nodes.get("Material Output").inputs["Surface"])
        target = nt.nodes.new("ShaderNodeTexImage")
        target.image = image
        nt.nodes.active = target
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 1
    scene.cycles.use_denoising = False
    if "FINISHED" not in bpy.ops.object.bake(type='EMIT', use_clear=False, margin=4, margin_type='EXTEND'):
        raise RuntimeError("Garage paint bake failed")
    image.filepath_raw = str(GLB.with_name("garage-paint.jpg"))
    image.file_format = 'JPEG'
    image.save(quality=90)


def export():
    if not bpy.data.filepath:
        bpy.ops.wm.open_mainfile(filepath=str(SOURCE))
    parts = list(bpy.data.collections["CodePark Garage"].objects)
    export_ivy(bpy.data.objects["Garage_Garden"])
    bake_paint([o for o in parts if "GrainSpace" in o.data.attributes])
    select(parts)
    result = bpy.ops.export_scene.gltf(
        filepath=str(GLB), export_format='GLB', use_selection=True,
        export_yup=True, export_animations=False, export_materials='NONE',
        export_texcoords=True, export_vertex_color='ACTIVE', export_extras=True)
    if "FINISHED" not in result:
        raise RuntimeError("Garage export failed")


if __name__ == "__main__":
    export()
