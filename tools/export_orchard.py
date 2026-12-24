"""Bake orchard.blend into rooted GLB meshes with emitter bounds in glTF extras."""
from pathlib import Path
import json
import bpy
from mathutils import Vector

out = Path(__file__).resolve().parents[1] / "assets/environment/orchard.glb"
roots = sorted((o for o in bpy.context.scene.objects if o.name.startswith("Tree_")), key=lambda o:o.name)
if not roots:
    raise RuntimeError("Open orchard.blend first")
deps = bpy.context.evaluated_depsgraph_get()
bpy.ops.object.select_all(action="DESELECT")
generated = []
try:
    for root in roots:
        verts, faces, colors, clusters, mask = [], [], [], [], []
        for obj in sorted(root.children_recursive, key=lambda o:o.name):
            if obj.type != "MESH" or obj.hide_render:
                continue
            tree_local = root.matrix_world.inverted() @ obj.matrix_world
            mesh = obj.evaluated_get(deps).data
            points = [tree_local @ v.co for v in mesh.vertices]
            base = len(verts)
            verts.extend(points)
            faces.extend([base+i for i in f.vertices] for f in mesh.polygons)
            leaf = obj.name.startswith("Crown")
            mask.extend([float(leaf)] * len(points))
            rgb = obj.active_material.diffuse_color[:3]
            if leaf:
                center = sum(points, Vector()) / len(points)
                radii = [max(abs(p[i]-center[i]) for p in points) for i in range(3)]
                clusters.append([round(v,4) for v in (center.x,center.z,-center.y,
                                 max(radii[0],radii[1]),radii[2],*rgb)])
            for p in points:
                # Occlusion gradient under the canopy and on the interior faces.
                ao = min(1., .48 + p.z*.108 + .086*p.xy.length) if leaf else .8
                colors.append((*[c*ao for c in rgb], 1.))
        if not clusters:
            raise ValueError("Missing Crown meshes under " + root.name)
        data = bpy.data.meshes.new(root.name + "_Baked")
        data.from_pydata(verts, [], faces)
        data.update()
        for poly in data.polygons:
            poly.use_smooth = True
        attr = data.color_attributes.new(name="Color", type="BYTE_COLOR", domain="POINT")
        for slot, rgba in zip(attr.data, colors):
            slot.color = rgba
        # Keep the leaf classification independent of seasonal color changes.
        data.attributes.new(name="_LEAF", type="FLOAT", domain="POINT").data.foreach_set("value", mask)
        baked = bpy.data.objects.new("Orchard_" + root.name, data)
        bpy.context.collection.objects.link(baked)
        generated.append(baked)
        baked["clusters"] = json.dumps(clusters, separators=(",",":"))
        baked.select_set(True)
    result = bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB',
        use_selection=True, export_materials='NONE', export_extras=True,
        export_texcoords=False, export_attributes=True, export_animations=False, export_yup=True,
        export_vertex_color='ACTIVE', export_all_vertex_colors=True)
    if "FINISHED" not in result:
        raise RuntimeError("GLB export failed")
finally:
    for obj in generated:
        mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)
