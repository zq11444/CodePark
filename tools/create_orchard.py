"""Create the original, editable CodePark orchard. Run in a fresh Blender session."""
from pathlib import Path
import bpy
import math
import random
from mathutils import Vector

target = Path(__file__).resolve().parents[1] / "resources/terrain/orchard.blend"
if bpy.data.filepath or target.exists():
    raise RuntimeError("Starter generator only. Edit orchard.blend and use export_orchard.py.")
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(751)

def paint(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    return mat

bark = paint("Bark", (.21, .096, .046))
foliage = [paint("Leaf_" + key, color) for key, color in [
    ("Linden", (.135, .39, .064)), ("Willow", (.059, .319, .127)),
    ("Honey", (.215, .425, .045))]]

def branch(points):
    verts, faces = [], []
    axis = (Vector(points[-1][:3]) - Vector(points[0][:3])).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    for j, (x, y, z, radius) in enumerate(points):
        for i in range(7):
            a = i * math.tau / 7
            verts.append(Vector((x, y, z)) + (math.cos(a)*u + math.sin(a)*v) * radius)
            if j:
                b, c = j*7+i, j*7+(i+1)%7
                faces.append((b-7, c-7, c, b))
    faces.append(tuple(range(len(verts)-7, len(verts))))
    mesh = bpy.data.meshes.new("Wood")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(bark)
    obj = bpy.data.objects.new("Branch", mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = root

def crown(center, radii):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2)
    obj = bpy.context.object
    obj.parent = root
    obj.name = "Crown"
    obj.location, obj.scale = center, radii
    obj.rotation_euler = (rng.uniform(-.19,.19), rng.uniform(-.2,.2), rng.random()*6)
    for vert in obj.data.vertices:
        vert.co *= rng.uniform(.88,1.11)
    obj.data.materials.append(foliage[k])
    for poly in obj.data.polygons:
        poly.use_smooth = True

for k, (width, tall, lean) in enumerate([(1.,1.,.11),(.78,1.17,-.16),(1.12,.91,.19)]):
    root = bpy.data.objects.new("Tree_" + str(k), None)
    bpy.context.collection.objects.link(root)
    root.location.x = (k-1)*5
    root.empty_display_size = .35
    branch([(0,0,-.12,.33), (.01,0,.31,.235), (-lean,0,1.14,.164),
            (lean,.04,1.95,.119), (lean*1.5,.1,3*tall,.068), (0,0,3.72*tall,.021)])
    for j in range(5):
        a = j * math.tau/5 + k
        x, y = math.cos(a), math.sin(a)
        branch([(x*.04,y*.04,.45,.15), (x*.32,y*.32,.08,.085), (x*.63,y*.63,-.058,.015)])
    for j in range(9):
        a = j*2.4 + k*.8
        r = (1.22 - j*.077) * width * rng.uniform(.85,1.08)
        x, y = math.cos(a)*r, math.sin(a)*r
        z = (2.19 + j*.18 + rng.uniform(-.12,.12))*tall
        base = 1.17 + j*.177
        branch([(-lean+.18*(base-1.17),0,base,.095-j*.004),
                (x*.74,y*.67,(base+z)*.48,.057),(x,y,z,.02)])
        crown((x,y,z), (width*rng.uniform(.72,1.05),width*.77,tall*rng.uniform(.5,.74)))
    crown((lean,0,3.88*tall), (width*1.04,width*.95,.75*tall))
    crown((0,0,2.86*tall),(width*1.23,width*1.15,1.04*tall))

bpy.ops.object.select_all(action='DESELECT')
bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
