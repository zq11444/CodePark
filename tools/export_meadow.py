"""Run with blender -b --disable-autoexec resources/terrain/AnimeGrass_Demo.blend --python-exit-code 1 -P tools/export_meadow.py"""
from pathlib import Path
import json
import bpy
import numpy as np

out = Path(__file__).resolve().parents[1] / "assets" / "environment" / "meadow"
out.mkdir(parents=True, exist_ok=True)
blade = bpy.data.objects["GrassBlade"]
# Export just the local mesh, independent of the demo's transforms and scatter nodes.
mesh = blade.data.copy()
mesh.materials.clear()
obj = bpy.data.objects.new("MeadowBlade", mesh)
bpy.context.scene.collection.objects.link(obj)
try:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    result = bpy.ops.export_scene.gltf(
        filepath=str(out / "blade.glb"), export_format="GLB", use_selection=True,
        export_materials="NONE", export_texcoords=False, export_animations=False,
        export_yup=True)
    if "FINISHED" not in result:
        raise RuntimeError("Grass export failed")
finally:
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(mesh)

for source, target in [("Grass_Height3.png", "height.png"), ("T_Flower.png", "flower.png")]:
    image = bpy.data.images[source]
    if image.packed_file:
        (out / target).write_bytes(image.packed_file.data)
    else:
        (out / target).write_bytes(Path(bpy.path.abspath(image.filepath)).read_bytes())

# Evaluate one repeat of the actual displacement graph. Bypass only the demo's
# painted path mask: CodePark supplies its own road and river exclusions.

def bake_field():
    source = bpy.data.objects["Ground.001"].modifiers["DataTransfer_BakeNormal"].object
    graph = source.modifiers["GeometryNodes"].node_group.copy()
    mask = graph.nodes["Mix"].inputs[0]
    for link in list(mask.links):
        graph.links.remove(link)
    mask.default_value = 1.0
    period = 1 / graph.nodes["Value"].outputs[0].default_value
    n = 256
    grid = bpy.data.meshes.new("MeadowSamples")
    sample = bpy.data.objects.new("MeadowSamples", grid)
    bpy.context.scene.collection.objects.link(sample)
    try:
        y, x = np.mgrid[0:n, 0:n]
        coords = np.stack((x + .5, y + .5, x * 0), axis=-1) * (period / n)
        grid.vertices.add(n*n)
        grid.vertices.foreach_set("co", coords.astype(np.float32).ravel())
        grid.update()
        sample.modifiers.new("Displace", "NODES").node_group = graph
        result = sample.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        values = np.empty((n, n, 3), dtype=np.float32)
        result.vertices.foreach_get("co", values.ravel())
        h = values[:, :, 2]
        if np.ptp(h) < .01:
            raise RuntimeError("DisplaceMesh produced a flat surface")
    finally:
        bpy.data.objects.remove(sample, do_unlink=True)
        bpy.data.meshes.remove(grid)
        bpy.data.node_groups.remove(graph)

    # Periodic central differences. R/G encode Blender X/Y (Three X/-Z).
    def slope(axis):
        return (np.roll(h, 1, axis) - np.roll(h, -1, axis)) * n / (2 * period)
    # Smooth before differentiation to approximate the coarser demo surface.
    for axis in (0, 1, 0, 1):
        h = (np.roll(h, 1, axis) + 2*h + np.roll(h, -1, axis)) * .25
    dx, dy = slope(1), slope(0)
    norm = np.sqrt(1 + dx*dx + dy*dy)
    # Smooth periodic noise for both wind scales, packed into the spare channel.
    rng = np.random.default_rng(7591)
    noise = np.zeros_like(h)
    for freq in (1, 2, 3, 4):
        for _ in range(4):
            a, b = rng.integers(1, freq+2, 2)
            noise += np.sin(2*np.pi*(a*x + rng.choice([-1, 1])*b*y)/n + rng.random()*6.283) / freq
    noise = np.clip(.5 + noise / (4 * noise.std()), 0, 1)
    rgba = np.stack((.5+.5*dx/norm, .5+.5*dy/norm, noise, np.ones_like(h)), axis=-1)
    image = bpy.data.images.new("MeadowField", width=n, height=n, alpha=False, is_data=True)
    try:
        image.pixels.foreach_set(rgba.astype(np.float32).ravel())
        image.filepath_raw = str(out / "field.png")
        image.file_format = "PNG"
        image.save()
    finally:
        bpy.data.images.remove(image)
    return round(period, 5)


def profile():
    ground = bpy.data.objects["Ground.001"]
    shader = ground.active_material.node_tree.nodes
    scatter = ground.modifiers["GN_Grass"].node_group.nodes

    def rgb(node, socket):
        value = next(i.default_value for i in shader[node].inputs if i.enabled and i.name == socket)
        return [round(c, 5) for c in value[:3]]

    def control(label):
        return round(next(n for n in scatter if n.label == label).outputs[0].default_value, 5)

    return dict(period=bake_field(), low=rgb("Mix.006", "A"), high=rgb("Mix.006", "B"),
                shade=rgb("Mix.004", "B"), gust=rgb("Mix.002", "B"),
                speed=control("WindWave_Speed"), strength=control("WindWave_Strength"),
                flutter=control("WindNoise_Strength"), flutterSpeed=control("WindNoise_Speed"),
                amplitude=control("WindAmplitute"))


(out / "profile.json").write_text(json.dumps(profile(), indent=2) + "\n", encoding="utf8")
