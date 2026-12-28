"""Export the two instanced streetlight meshes from the edited Blender source."""
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "resources/lamps/codepark-lantern.blend"
GLB = ROOT / "assets/environment/codepark-lantern.glb"


def frame_atlas(frame):
    # Keep the original leaf and petal illustrations at full resolution. Bake
    # procedural timber and iron into the other half of the same linear map.
    mesh = frame.data
    metal, oak, stems, ivy = mesh.materials
    nodes = ivy.node_tree.nodes
    image = next(n.image for n in nodes if n.type == 'TEX_IMAGE')
    gain = next(n.inputs['Scale'].default_value for n in nodes
                if n.type == 'VECT_MATH' and n.operation == 'SCALE')
    w, h = image.size
    pixels = np.empty((2*h, w, 4), dtype=np.float32)
    image.pixels.foreach_get(pixels[:h].ravel())
    pixels[:h, :, :3] *= gain / 2
    pixels[:24, :24, :3] = .5

    bpy.ops.object.select_all(action='DESELECT')
    frame.select_set(True)
    bpy.context.view_layer.objects.active = frame
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    for face in mesh.polygons:
        face.select = face.material_index in (0, 1)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.smart_project(island_margin=.003, margin_method='FRACTION',
                             rotate_method='AXIS_ALIGNED', angle_limit=1.15)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = mesh.uv_layers['Illustration'].data
    for face in mesh.polygons:
        for i in face.loop_indices:
            if face.material_index in (0, 1):
                uv[i].uv.y = .505 + .49 * uv[i].uv.y
            elif face.material_index == 2:
                uv[i].uv = (12 / w, 12 / (2*h))
            else:
                uv[i].uv.y *= .5

    # Only bake the pigment variation. Vertex colours and real-time lighting
    # remain independent, with half grey as a neutral multiplier.
    target = bpy.data.images.new("Lantern detail", width=w, height=2*h, alpha=False)
    target.colorspace_settings.name = 'Non-Color'
    target.generated_color = (.5, .5, .5, 1)
    for mat in (metal, oak, stems, ivy):
        nt = mat.node_tree
        output = nt.nodes.get("Material Output")
        emission = nt.nodes.new("ShaderNodeEmission")
        if mat in (metal, oak):
            pigment = next(n for n in nt.nodes if n.type == 'VERTEX_COLOR')
            for link in list(pigment.outputs['Color'].links):
                link.to_socket.default_value = (.5, .5, .5, 1)
                nt.links.remove(link)
            bsdf = nt.nodes.get("Principled BSDF")
            nt.links.new(bsdf.inputs["Base Color"].links[0].from_socket, emission.inputs["Color"])
        else:
            emission.inputs["Color"].default_value = (.5, .5, .5, 1)
        nt.links.new(emission.outputs[0], output.inputs["Surface"])
        bake = nt.nodes.new("ShaderNodeTexImage")
        bake.image = target
        nt.nodes.active = bake
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 1
    scene.cycles.use_denoising = False
    if 'FINISHED' not in bpy.ops.object.bake(type='EMIT', use_clear=False, margin=3, margin_type='EXTEND'):
        raise RuntimeError("Lantern bake failed")
    baked = np.empty_like(pixels)
    target.pixels.foreach_get(baked.ravel())
    pixels[h:] = baked[h:]
    target.pixels.foreach_set(pixels.ravel())
    target.filepath_raw = str(GLB.with_name("lantern-detail.png"))
    target.file_format = 'PNG'
    target.save()


def export():
    if not bpy.data.filepath:
        bpy.ops.wm.open_mainfile(filepath=str(SOURCE))
    parts = bpy.data.collections['CodePark Lantern'].objects
    frame_atlas(parts['Lantern_Frame'])
    parts['Lantern_Glass'].select_set(True)
    result = bpy.ops.export_scene.gltf(
        filepath=str(GLB), export_format='GLB', use_selection=True,
        export_yup=True, export_animations=False, export_materials='NONE',
        export_texcoords=True, export_vertex_color='ACTIVE')
    if 'FINISHED' not in result:
        raise RuntimeError("Lantern export failed")


if __name__ == "__main__":
    export()
