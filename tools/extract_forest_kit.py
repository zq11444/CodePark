"""Extract the runtime Forest Pond environment kit from the demo .blend.

Run inside Blender (GUI or MCP) with resources/terrain/forest-pond.blend open:

    exec(compile(open("D:/Github/CodePark/tools/extract_forest_kit.py", encoding="utf-8").read(),
                 "extract_forest_kit.py", "exec"))

It writes assets/environment/forest-kit.glb and forest-kit.json. The source file is
never saved or overwritten; every helper object/material lives in a temporary
collection that is removed before the script returns.
"""
import bpy
import math
import zlib
import json
from pathlib import Path
from mathutils import Matrix

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'environment'
OUT.mkdir(parents=True, exist_ok=True)
KIT_URL = 'assets/environment/forest-kit.glb'

# Canvas: cleanup any previous preview helpers (safe if this is a rerun).
old_col = bpy.data.collections.get('_CP_ENV_KIT')
if old_col:
    for obj in list(old_col.objects):
        mesh = obj.data if obj.type == 'MESH' else None
        bpy.data.objects.remove(obj, do_unlink=True)
        if mesh and mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    bpy.data.collections.remove(old_col)

# Clean, single-material vertex-colour material used only by the extracted kit.
VC_MAT = bpy.data.materials.get('CP_VertexColor') or bpy.data.materials.new('CP_VertexColor')
VC_MAT.use_nodes = True
VC_MAT.use_backface_culling = False
nt = VC_MAT.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
vc = next((n for n in nt.nodes if n.type == 'VERTEX_COLOR'), None)
if vc is None:
    vc = nt.nodes.new('ShaderNodeVertexColor')
vc.layer_name = 'Col'
nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.94
bsdf.inputs['Metallic'].default_value = 0.0

TEMP_COL = bpy.data.collections.new('_CP_ENV_KIT')
bpy.context.scene.collection.children.link(TEMP_COL)
KIT = {}


def palette_color(obj):
    mats = [m for m in obj.data.materials if m]
    if not mats:
        return (0.5, 0.5, 0.5)
    material = mats[0]
    if material.node_tree:
        ramp = next((n for n in material.node_tree.nodes if n.type == 'VALTORGB'), None)
        if ramp:
            # Deterministic palette lookup keyed by source object name.
            sample = zlib.crc32(f'{obj.name}:0'.encode('utf-8')) / 4294967295
            color = ramp.color_ramp.evaluate(sample)
            return (float(color[0]), float(color[1]), float(color[2]))
    c = material.diffuse_color
    return (float(c[0]), float(c[1]), float(c[2]))


def eval_world_mesh(obj, rotate_flat=False, apply_modifiers=True):
    if apply_modifiers:
        dg = bpy.context.evaluated_depsgraph_get()
        evaluated = obj.evaluated_get(dg)
        mesh = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=False, depsgraph=dg)
    else:
        mesh = obj.data.copy()
    mesh.transform(obj.matrix_world)
    if rotate_flat:
        mesh.transform(Matrix.Rotation(math.radians(90), 4, 'X'))
    return mesh


def build_asset(name, sources, target_height=None, max_dim=None, apply_modifiers=True):
    """sources: list of (Blender object, rotate_flat). Returns a normalized mesh object."""
    verts = []
    faces = []
    face_colors = []
    source_names = []
    for obj, rotate_flat in sources:
        mesh = eval_world_mesh(obj, rotate_flat, apply_modifiers)
        base = len(verts)
        verts.extend(tuple(v.co) for v in mesh.vertices)
        color = palette_color(obj)
        for poly in mesh.polygons:
            faces.append([base + i for i in poly.vertices])
            face_colors.append(color)
        source_names.append(obj.name)
        bpy.data.meshes.remove(mesh)

    xs = [v[0] for v in verts]
    ys = [v[1] for v in verts]
    zs = [v[2] for v in verts]
    cx = (min(xs) + max(xs)) / 2.0
    cy = (min(ys) + max(ys)) / 2.0
    min_z = min(zs)
    if target_height is not None:
        scale = target_height / (max(zs) - min_z)
    elif max_dim is not None:
        scale = max_dim / max(max(xs) - min(xs), max(ys) - min(ys), max(zs) - min_z)
    else:
        scale = 1.0
    verts = [((x - cx) * scale, (y - cy) * scale, (z - min_z) * scale) for x, y, z in verts]

    mesh = bpy.data.meshes.new(name + '_mesh')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    attr = mesh.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
    for poly, color in zip(mesh.polygons, face_colors):
        for loop_index in poly.loop_indices:
            attr.data[loop_index].color = (color[0], color[1], color[2], 1.0)
    mesh.color_attributes.active_color = attr
    for poly in mesh.polygons:
        poly.use_smooth = False
    mesh.materials.append(VC_MAT)
    mesh.calc_loop_triangles()

    obj = bpy.data.objects.new(name, mesh)
    TEMP_COL.objects.link(obj)
    obj['source_objects'] = ', '.join(source_names)
    info = {
        'name': name,
        'sourceObjects': source_names,
        'vertices': len(mesh.vertices),
        'triangles': len(mesh.loop_triangles),
        'scaleApplied': round(scale, 4),
        'bboxSize': [
            round(max(v.co.x for v in mesh.vertices) - min(v.co.x for v in mesh.vertices), 3),
            round(max(v.co.y for v in mesh.vertices) - min(v.co.y for v in mesh.vertices), 3),
            round(max(v.co.z for v in mesh.vertices) - min(v.co.z for v in mesh.vertices), 3)
        ]
    }
    KIT[name] = (obj, info)
    print('@@ASSET', json.dumps(info))
    return obj


def tree_sources(root_name):
    root = bpy.data.objects[root_name]
    return [(root, False)] + [(child, False) for child in root.children_recursive]


# One representative of each source pine species, normalized to 4m for the main scene.
build_asset('Pine_A', tree_sources('Pine1.001'), target_height=4.0)
build_asset('Pine_B', tree_sources('Pine2.005'), target_height=4.0)
build_asset('Pine_C', tree_sources('Pine3.001'), target_height=4.0)

# Low-poly grass blades, normalized to 0.55m at runtime scale 1.
# Solidify is skipped: the runtime material is double-sided, keeping the blade look
# while reducing each grass instance from 168-232 triangles to 40-56.
for name, src in [('Grass_A', 'Grass.B1'), ('Grass_B', 'Grass.B2'), ('Grass_C', 'Grass.B3')]:
    build_asset(name, [(bpy.data.objects[src], False)], target_height=0.55, apply_modifiers=False)

# Four rock variants, unit-sized with base at z=0.
for name, src in [('Rock_A', 'rock.006'), ('Rock_B', 'rock.005'), ('Rock_C', 'rock.007'), ('Rock_D', 'rock.009')]:
    build_asset(name, [(bpy.data.objects[src], False)], max_dim=1.0)

# Fallen deadwood cards, laid flat and unit-sized with base at z=0.
for name, src in [('Branch_A', 'Vert.002'), ('Branch_B', 'Vert.004'), ('Branch_C', 'Vert.006')]:
    build_asset(name, [(bpy.data.objects[src], True)], max_dim=1.0)

# Export the whole kit as one GLB. All kit objects are at identity here.
bpy.ops.object.select_all(action='DESELECT')
for obj, _ in KIT.values():
    obj.select_set(True)
bpy.context.view_layer.objects.active = KIT['Pine_A'][0]
kit_path = OUT / 'forest-kit.glb'
result = bpy.ops.export_scene.gltf(
    filepath=str(kit_path), export_format='GLB', use_selection=True,
    export_apply=True, export_yup=True, export_materials='EXPORT',
    export_vertex_color='ACTIVE', export_all_vertex_colors=False,
    export_active_vertex_color_when_no_material=True,
    export_cameras=False, export_lights=False, export_animations=False,
    export_extras=True, export_normals=True,
)
print('@@EXPORT', result, kit_path, kit_path.stat().st_size)

manifest = {
    'name': 'forest-kit',
    'description': 'Runtime env kit extracted from the Forest Pond source scene',
    'sourceBlend': 'resources/terrain/forest-pond.blend',
    'sourceAuthor': 'Uncle.Ami (Forest Pond); HDRI not used',
    'licenseNote': 'Original source did not state an additional license; reuse is by project owner request for local experimentation.',
    'material': 'CP_VertexColor: one PBR material, per-face colors baked into COLOR_0',
    'normalization': {
        'Pine_A/B/C': 'base at z=0, height normalized to 4.0m',
        'Grass_A/B/C': 'base at z=0, height normalized to 0.55m',
        'Rock_A/B/C/D': 'base at z=0, max dimension normalized to 1.0m',
        'Branch_A/B/C': 'laid flat, base at z=0, max dimension normalized to 1.0m'
    },
    'assets': {name: info for name, (_, info) in KIT.items()}
}
(OUT / 'forest-kit.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print('@@MANIFEST', OUT / 'forest-kit.json')

# Leave the live Blender scene clean: remove helper objects, collection and material.
bpy.ops.object.select_all(action='DESELECT')
for obj, _ in KIT.values():
    mesh = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    if mesh.users == 0:
        bpy.data.meshes.remove(mesh)
if TEMP_COL.name in bpy.data.collections:
    bpy.data.collections.remove(TEMP_COL)
if VC_MAT.users == 0:
    bpy.data.materials.remove(VC_MAT)
bpy.context.view_layer.update()
print('@@DONE')
