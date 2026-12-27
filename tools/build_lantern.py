"""CodePark roadside lantern. Game coordinates in metres, +Z towards the road."""
from math import cos, sin, pi
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_parts import Part, X, Y, Z, FLAT, SIDE, rgb, garden_details

ROOT = Path(__file__).resolve().parents[1]
BLEND = ROOT/"resources/lamps/codepark-lantern.blend"
GLB = ROOT/"assets/environment/codepark-lantern.glb"
IRON, OAK, BRASS, CLAY = "383330", "99522c", "eeb057", "c54925"
HEAD = 1.45


def lathe(part, z, rings, sides=6, phase=0):
    """A faceted turning. Ring colour applies to the band above it."""
    for (y,r,color),(top,r2,_) in zip(rings,rings[1:]):
        rows = []
        for height,radius in ((y,r),(top,r2)):
            rows.append([part.point(Vector((radius*cos(a),height,z-radius*sin(a))),rgb(color))
                         for a in (phase+k*2*pi/sides for k in range(sides))])
        a,b = rows
        for k in range(sides):
            part.faces.append((a[k-1],a[k],b[k],b[k-1]))
        if y == rings[0][0]:
            part.faces.append(tuple(reversed(a)))
        if top == rings[-1][0]:
            part.faces.append(tuple(b))


def structure(body):
    lathe(body,0,[(-.12,.24,"82715e"),(.205,.24,"bca080"),(.24,.215,"cbb18c"),
                  (.568,.19,"e2c89c"),(.583,.227,"c49061"),(.668,.222,IRON),
                  (.715,.164,IRON)],8,pi/8)
    body.box(0,2.804,0,.21,4.25,.222,OAK,.023)
    for y in (.807,1.24,3.718,4.524,4.9):
        body.box(0,y,0,.246,.102,.262,IRON,.013)
        body.box(0,y+.041,0,.25,.019,.265,BRASS,.005)
        body.disc((0,y-.008,0),.03,.275,"d08b3d",SIDE,8)
    # Mortised beam with copper end guards and a tiled cap.
    body.box(0,4.729,.641,.178,.181,1.978,"ac6234",.021)
    for z in (-.292,1.45):
        body.box(0,4.728,z,.204,.203,.089,IRON,.012)
        body.disc((0,4.728,z),.034,.221,BRASS,SIDE,8)
    lathe(body,0,[(4.955,.205,IRON),(4.993,.218,"ed7637"),(5.048,.199,CLAY),
                  (5.202,.063,BRASS),(5.26,.044,BRASS)],4,pi/4)
    # Forge a curled iron knee between the pole and beam.
    def point(y,z):
        return Vector((0,y,z))
    def band(path,r,c):
        for a,b in zip(path,path[1:]):
            body.rod(a,b,r,c,8)
    band([point(3.736+.941*sin(k*pi/28),1.002-.921*cos(k*pi/28)) for k in range(15)],.039,IRON)
    curl = []
    for i in range(29):
        t=i/28
        a=pi*.77-1.82*pi*t
        r=.284-.226*t
        curl.append(point(4.19+sin(a)*r,.552+cos(a)*r))
    band(curl,.022,IRON)
    body.rod(curl[0],point(4.37,.322),.026,IRON)
    body.disc(curl[-1],.047,.065,BRASS,SIDE,10)
    for sign in (-1,1):
        body.box(sign*.105,2.505,0,.006,2.164,.049,"bb6c38")
    # A short flowering runner around the outer end, clear of the glass.
    rng = Random(729)
    leaf, flower = garden_details(body,rng)
    for sign in (-1,1):
        p = Vector((sign*.095,4.849,.237))
        for j in range(12):
            q=Vector((sign*.12,4.84-.105*max(0,j-5),.22-.091*min(j,6)+.065*sin(j)))
            body.rod(p,q,.018,"487036",5)
            leaf(q,Vector((sign*.53,(-1)**j*.63-.53,(-1)**j)),rng.uniform(.148,.247))
            if j in (2,6,9):
                # Rotate the shared meadow flower to face along the road.
                first = len(body.vertices)
                flower(Vector((0,0,0)))
                for k in range(first,len(body.vertices)):
                    x,y,z=body.vertices[k]
                    body.vertices[k]=(q.x+sign*(.096-y*.7),-q.z+sign*x*.7,q.y+z*.7)
            p=q


def lantern(body,glass):
    lathe(body,HEAD,[(3.395,.031,BRASS),(3.494,.076,IRON),(3.562,.254,BRASS),
                     (3.586,.266,IRON),(3.644,.252,IRON)])
    lathe(glass,HEAD,[(3.64,.219,"ffbd52"),(3.72,.262,"ffedb7"),
                      (4.212,.306,"ffce72"),(4.28,.317,"ffce72")])
    for k in range(6):
        a = k*pi/3
        def pt(y,r):
            return Vector((r*cos(a),y,HEAD-r*sin(a)))
        body.rod(pt(3.605,.231),pt(3.719,.269),.021,IRON,6)
        body.rod(pt(3.719,.269),pt(4.292,.33),.021,IRON,6)
        body.rod(pt(4.352,.423),pt(4.518,.104),.014,"fc9447",6)
    lathe(body,HEAD,[(4.258,.346,IRON),(4.303,.35,BRASS),(4.32,.439,"a5351c"),
                     (4.363,.427,CLAY),(4.496,.161,"eb7135"),(4.545,.113,IRON),
                     (4.604,.079,BRASS),(4.66,.064,BRASS)])


def build():
    if bpy.data.filepath:
        raise RuntimeError("Use a fresh file, or --export-only to export edits")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    collection = bpy.data.collections.new("CodePark Lantern")
    bpy.context.scene.collection.children.link(collection)
    body,glass = Part("Lantern_Frame"),Part("Lantern_Glass")
    structure(body)
    lantern(body,glass)
    body.create(collection)
    glass.create(collection,emission=.64)
    bpy.context.scene.unit_settings.system = 'METRIC'
    for area in bpy.context.screen.areas:
        if area.type != 'VIEW_3D':
            continue
        space = area.spaces.active
        space.overlay.show_overlays = False
        space.shading.type = 'MATERIAL'
        space.shading.studiolight_background_alpha = .18
        view = space.region_3d
        view.view_location = (0,-.659,2.612)
        view.view_rotation = Vector((-10,3.52,-1.62)).to_track_quat('-Z','Y')
        view.view_distance = 11.54
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND),compress=True)


if __name__ == "__main__":
    if "--export-only" not in sys.argv:
        build()
    bpy.ops.object.select_all(action='DESELECT')
    for obj in bpy.data.collections["CodePark Lantern"].objects:
        obj.select_set(True)
    result = bpy.ops.export_scene.gltf(filepath=str(GLB),export_format='GLB',
        use_selection=True,export_yup=True,export_animations=False,
        export_materials='NONE',export_vertex_color='ACTIVE')
    if 'FINISHED' not in result:
        raise RuntimeError("Lantern export failed")
