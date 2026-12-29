"""Blender -b --factory-startup --python-exit-code 1 -P tools/build_wayfinder.py

Use -- --export-only to publish edits to the saved assemblies. All parts use
the common ground origin. +Z in the game (Blender -Y) faces approaching cars.
"""
from math import cos, sin, pi
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from blender_parts import Part, FRONT, X, Y, Z, rgb

SOURCE = ROOT / 'resources/sign/wayfinder.blend'
GAME = ROOT / 'assets/environment/wayfinder.glb'
rng = Random(308)
iron, brass, honey, oak = '374342', 'd7a860', 'e0a760', '744631'


def ball(part, center, radius, colour, tilt=0, segments=9, rows=5):
    """Faceted oval with two poles, rotated in the face plane."""
    rx, ry, rz = radius
    c = Vector(center)
    u = X*cos(tilt) + Y*sin(tilt)
    v = Y*cos(tilt) - X*sin(tilt)
    col = rgb(colour)
    south = part.point(c - v*ry, col)
    north = part.point(c + v*ry, col)
    for j in range(1, rows):
        a = pi*(j/rows - .5)
        ring = []
        for i in range(segments):
            t = 2*pi*i/segments
            p = c + ry*sin(a)*v + cos(a)*(rx*cos(t)*u - rz*sin(t)*Z)
            ring.append(part.point(p, col))
        for i in range(segments):
            if j == 1:
                part.faces.append((south, ring[i], ring[i-1]))
            else:
                part.faces.append((prev[i-1], prev[i], ring[i], ring[i-1]))
            if j == rows-1:
                part.faces.append((north, ring[i-1], ring[i]))
        prev = ring


def timber():
    wood = Part('Cedar')
    # Mortised post and diagonal struts behind the board.
    wood.box(0, 1.17, -.105, .26, 2.78, .26, 'a25e34', .024)
    for side in [-1, 1]:
        d = Vector((.81*side, .62, 0)).normalized()
        wood.panel((.54*side, 1.27, -.095), 1.18, .142, .17, 'b8723e',
                   plane=(d, Z.cross(d)), bevel=.012)
        wood.box(side*.13, 1.02, -.11, .03, .26, .22, iron)
        for y in [.96, 1.10]:
            wood.disc((side*.146, y, -.105), .034, .018, brass, (Y, Z), 6)
    for y, h in [(.21,.34), (.44,.055), (.963,.16), (1.51,.12)]:
        wood.box(0, y, -.105, .289, h, .293, iron, .008)
        wood.box(0, y + h*.26, -.105, .295, .015, .296, 'bf8841')
        wood.disc((0,y-.014,.052), .03,.018,brass,FRONT,6)
    # Tapered long grain strokes are actually in the mesh.
    for i in range(15):
        x = rng.uniform(-.097,.097)
        y = rng.uniform(.38,1.34)
        size = rng.uniform(.08,.42)
        col = rgb(rng.choice(['6e3d22','c7824b','824323']))
        wood.faces.append(tuple(wood.point(Vector((x+dx, y+t*size,.026)), col)
                                for dx,t in [(0,0),(.008,.54),(.003,1),(-.004,.43)]))
    wood.panel((0,2.12,.037), 3.78,1.14,.23, oak,.093,bevel=.024)
    for y in [1.72,2.12,2.52]:
        wood.panel((0,y,-.09),3.65,.355,.067,'a76537',.022,bevel=.009)
    for side in [-1,1]:
        wood.box((side*1.29),2.12,-.143,.145,1.08,.088,'764325',.009)
        for y in [1.72,2.52]:
            wood.disc((side*1.29,y,-.198),.039,.029,iron,FRONT,6)
    # Rubbed edges and pinned corner straps around the cedar slab.
    wood.panel((0,2.12,.154),3.69,1.038,.032,honey,.08,bevel=.009)
    wood.panel((0,2.12,.169),3.55,.926,.012,'9e693c',.032)
    for side in [-1,1]:
        for top in [-1,1]:
            corner = [(0,0),(.33,0),(.29,.058),(.147,.058),
                      (.092,.119),(.092,.224),(.036,.274),(0,.227)]
            outline = [(side*(1.85-u),top*(.514-v)) for u,v in corner]
            if side*top < 0:
                outline.reverse()
            wood.solid((0,2.12,.181),lambda _:outline,.031,iron)
            for u,v in [(.051,.063),(.231,.028),(.044,.183)]:
                x,y = side*(1.85-u),2.12+top*(.514-v)
                wood.disc((x,y,.204),.017,.018,brass,FRONT,8)
        # Recessed brass carriage bolts sit at the ends of the grain.
        x = side*1.619
        wood.disc((x,2.12,.182),.056,.018,'724325',FRONT,10)
        wood.disc((x,2.12,.197),.042,.02,'e8b36e',FRONT,10)
        wood.disc((x,2.12,.211),.026,.014,'684332',FRONT,6)
        wood.box(x,2.12,.22,.032,.007,.006,'2c2120')
    for i in range(54):
        length = rng.uniform(.05,.42)
        x = rng.uniform(-1.74,1.74-length)
        y = rng.choice([1.618,1.647,2.59,2.626])+rng.uniform(-.01,.01)
        col = rgb(rng.choice(['97552d','bd6d34','ecb972']))
        wood.faces.append(tuple(wood.point(Vector((x+t*length,y+dy,.172)), col)
                                for t,dy in [(0,0),(.44,-.005),(1,0),(.7,.005)]))
    # woody leader beneath the small clipping from the street lantern
    vine = [(.24,1.039,.012),(.46,1.266,.055),(.69,1.374,.071),
            (.834,1.458,.073),(.881,1.319,.068),(.909,1.167,.079),
            (1.033,1.093,.081),(1.085,.988,.074)]
    for a,b in zip(vine,vine[1:]):
        wood.rod(a,b,.012,'617036',5)
    return wood


def roof_height(x, z):
    # A shallow camber above the board and an eased lip at the ends.
    u, v = x/1.94, abs(z)/.43
    return 2.942 - .083*u*u + .081*u**8 - .249*v + .057*v*v


def roof():
    cap = Part('Verdigris canopy')
    cap.box(0,2.705,0,3.76,.087,.614,'57372a',.012)
    cap.box(0,2.659,0,3.73,.026,.415,'c18a50',.008)
    # Bent standing-seam copper. Share the cross section between the two
    # sides and use a slightly different wash on each hand-cut sheet.
    def strip(x0,x1,depths,tint,lift=0):
        outlines = []
        for x in [x0,x1]:
            profile = [(z,roof_height(x,z)+dy+lift) for z,dy in depths]
            outlines.append([cap.point(Vector((x,y,z)),rgb(tint)) for z,y in profile])
        a,b = outlines
        for j in range(len(a)):
            cap.faces.append((a[j-1],b[j-1],b[j],a[j]))
        cap.faces.extend([tuple(a),tuple(reversed(b))])

    palette = ['41706a','466f68','517c71','476e69','4a7570','53796d','406961','538076']
    for side in [-1,1]:
        surface = [(side*z,y) for z,y in [(0,0),(.19,0),(.36,0),(.415,0),
                                            (.415,-.042),(.36,-.042),(.19,-.042),(0,-.042)]]
        if side < 0:
            surface.reverse()
        for i,shade in enumerate(palette):
            x0 = -1.92 + .48*i
            strip(x0,x0+.48,surface,shade)
        for i in range(9):
            x = -1.92 + .48*i
            strip(x-.017,x+.017,surface,'799782',.031)
        # Rolled drip edge, wood fascia, and a thin strip of exposed metal.
        for i in range(16):
            x = -1.92+.24*i
            for z,dy,r,tint in [(.38,-.067,.048,'4a3026'),(.417,-.014,.028,'33514e'),
                               (.432,.002,.008,'b9b87c')]:
                def edge(u):
                    return (u,roof_height(u,z)+dy,side*z)
                cap.rod(edge(x),edge(x+.24),r,tint,7)
    for i in range(8):
        x = -1.92+.48*i
        cap.rod((x,roof_height(x,0),0),(x+.48,roof_height(x+.48,0),0),.068,'345957',10)
    for x in [-1.913,-.96,0,.96,1.913]:
        cap.disc((x,roof_height(x,0),0),.073,.047,'b3915a',(Y,Z),10)
    # Fine drawn abrasions in the direction of water run-off.
    wear = Random(701)
    for i in range(100):
        x = wear.uniform(-1.88,1.88)
        z = wear.uniform(.02,.34)
        length = min(.39-z,wear.uniform(.018,.15))
        col = rgb(wear.choice(['668578','839b86','3b615d','455d51']))
        points = [(x,z),(x+.005,z+length*.6),(x,z+length),(x-.007,z+length*.25)]
        cap.faces.append(tuple(cap.point(Vector((u,roof_height(u,v)+.012,v)),col)
                               for u,v in points))
    return cap


def lantern():
    frame = Part('Hanging lamp')
    light = Part('Wayfinder_Glass')
    x = -1.427
    # A real eye and chain pick up the little hexagonal lantern.
    frame.box(x,1.558,.025,.20,.066,.25,iron,.009)
    for i in range(9):
        a, b = i*2*pi/9, (i+1)*2*pi/9
        frame.rod((x+.06*cos(a),1.474+.075*sin(a),.04),
                  (x+.06*cos(b),1.474+.075*sin(b),.04),.012,iron,5)
    def ring(y,r):
        return [(x+r*cos(i*pi/3), y, .04-r*sin(i*pi/3)) for i in range(6)]
    for part, sections, col in [
        (frame,[(1.26,.205),(1.38,.081),(1.414,.057)],'355453'),
        (light,[(.917,.118),(1.236,.164)],'ffe8a3'),
        (frame,[(.82,.052),(.90,.147)],'394740')]:
        for j,(y,r) in enumerate(sections):
            strip = [part.point(Vector(p), rgb(col)) for p in ring(y,r)]
            if j:
                for k in range(6):
                    part.faces.append((prev[k-1],prev[k],strip[k],strip[k-1]))
            prev = strip
    for a,b in zip(ring(.916,.124),ring(1.238,.169)):
        frame.rod(a,b,.014,iron,5)
    for y,r,col in [(.81,.044,brass),(.90,.156,iron),(.923,.14,brass),
                    (1.231,.181,iron),(1.254,.209,brass),(1.38,.088,brass)]:
        frame.disc((x,y,.04),r,.028,col,sides=6)
    # Wire gallery, amber crown and pendant on the cast lantern base.
    for y,r in [(1.148,.166),(.981,.145)]:
        frame.disc((x,y,.04),r,.012,'574735',sides=6)
    for j in range(6):
        a = ring(1.231,.183)[j]
        c = ring(1.148,.169)[j]
        b = ring(1.148,.169)[j-1]
        mid = ((c[0]+b[0])*.5,1.148,(c[2]+b[2])*.5)
        frame.rod(a,mid,.008,brass,4)
        frame.rod(mid,ring(1.231,.183)[j-1],.008,brass,4)
    ball(frame,(x,.771,.04),(.045,.058,.045),'c69755',0,8,4)
    return frame, light


def plant_cutting(path, source, name, keep, place):
    """Take whole mesh islands, preserving the authored colours, petals and UVs."""
    import bmesh
    with bpy.data.libraries.load(str(ROOT / path), link=False) as (_, target):
        target.objects = [source]
    obj = target.objects[0]
    obj.name = name
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    discard = []
    # Each flower, leaflet and stem segment has a separate connected surface.
    for v in bm.verts:
        if v.tag:
            continue
        stack = [v]
        island = []
        while stack:
            point = stack.pop()
            if point.tag:
                continue
            point.tag = True
            island.append(point)
            stack.extend(edge.other_vert(point) for edge in point.link_edges)
        center = sum((point.co for point in island), Vector()) / len(island)
        if not keep(center, v.link_faces[0].material_index):
            discard.extend(island)
    bmesh.ops.delete(bm,geom=discard,context='VERTS')
    for point in bm.verts:
        point.co = place(*point.co)
    # In both source files the final two slots are stems and botanical ink.
    bm.to_mesh(obj.data)
    bm.free()
    while len(obj.data.materials) > 2:
        obj.data.materials.pop(index=0)
    if {f.material_index for f in obj.data.polygons} != {0,1}:
        raise ValueError('Missing botanical ink on ' + name)
    obj.data.update()
    bpy.context.scene.collection.objects.link(obj)
    return obj


def summer_growth():
    def cascade(x,y,z):
        # Fold the garage awning's left corner over the copper roof.
        u = 1.818 - (x+6.86)*.373
        v = -.343 - (y-4.816)*.36 - .105*max(0,1-abs(z-4.69)*4)
        h = 2.676 + (z-4.53)*.49
        return u, v, min(h,roof_height(u,v)+.052+(4.82-y)*.22)

    def spray(x,y,z):
        # Turn the right side of the lantern post towards approaching drivers.
        u, h = y-.075, z-4.8
        return .592 + .86*u-.34*h, -.48*x, 1.334+.55*u+.80*h

    ivy = plant_cutting('resources/garage/codepark-garage.blend','Garage_Garden',
                        'Wayfinder_Ivy',lambda p,m:p.x < -5 and p.y > 4,cascade)
    sprig = plant_cutting('resources/lamps/codepark-lantern.blend','Lantern_Frame',
                          'Lantern blossom',lambda p,m:m>=2 and p.x>0,spray)
    # The two source models carry the same hand-painted leaf and petal atlas.
    for i,material in enumerate(ivy.data.materials):
        sprig.data.materials[i] = material
    bpy.ops.object.select_all(action='DESELECT')
    ivy.select_set(True)
    sprig.select_set(True)
    bpy.context.view_layer.objects.active = ivy
    bpy.ops.object.join()
    ivy.select_set(False)
    bpy.data.orphans_purge(do_recursive=True)


def sparrow():
    bird = Part('Ridge sparrow')
    # A plump, cream-cheeked sparrow looking down the lane.
    for x in [.64,.82]:
        bird.rod((x,3.133,.008),(x,3.273,.014),.019,'7e3b16',6)
        bird.rod((x,3.13,-.044),(x,3.129,.094),.021,'de9037',6)
    for j in range(3):
        ball(bird,(1.02,3.358,.044-j*.056),(.238,.049,.069),
             ['59332c','9b5334','482b29'][j],.25+j*.15,7,4)
    ball(bird,(.74,3.349,0),(.30,.219,.212),'a5724b',.09,18,11)
    ball(bird,(.648,3.32,.026),(.231,.191,.197),'ffebbf',-.18,18,10)
    for side in [-1,1]:
        ball(bird,(.836,3.354,side*.168),(.205,.109,.071),'673328',.20)
        for i in range(3):
            ball(bird,(.76+i*.054,3.373-i*.019,side*(.23-i*.006)),
                 (.066,.017,.016),'f3bc75',-.45,7,4)
    ball(bird,(.616,3.568,.022),(.217,.197,.214),'744835',.11,20,13)
    ball(bird,(.564,3.532,.044),(.181,.143,.196),'fff1c8',0,18,11)
    for s in [-1,1]:
        ball(bird,(.55,3.59,.022+s*.193),(.105,.059,.029),'502c28',.06)
        ball(bird,(.508,3.588,.021+s*.213),(.036,.043,.026),'201d23')
        ball(bird,(.499,3.602,.02+s*.237),(.012,.013,.007),'fff8d8',0,6,4)
        ball(bird,(.594,3.513,.044+s*.19),(.046,.021,.011),'ed9960',0,7,4)
    bird.solid((.388,3.547,.064), lambda _:[(-.101,-.011),(.028,-.042),(.025,.045)],.09,'e99928')
    for x,y in [(.681,3.761),(.726,3.739)]:
        ball(bird,(x,y,0),(.078,.023,.027),'733623',.46,7,4)
    ball(bird,(.66,3.452,.016),(.26,.062,.248),'af3c2c',-.035,12,5)
    ball(bird,(.831,3.45,.17),(.069,.066,.074),'d75d3e')
    bird.solid((.85,3.45,.139), lambda _: [
        (0,-.023),(.198,-.04),(.334,.012),(.432,-.008),(.397,.046),
        (.456,.078),(.333,.105),(.173,.028),(0,.044)],.033,'bf4633')
    # Cast feet grip the curved copper ridge.
    for x in [.64,.82]:
        for d in [-1,1]:
            bird.rod((x,3.138,.012),(x+.029*d,3.085,.087),.012,'c68742',5)
    # Soften the silhouette and tuck the bird into the roof line.
    origin = Vector((.73,0,3.13))
    bird.vertices = [tuple((Vector(v)-origin)*.80+Vector((.91,0,roof_height(.91,0)+.068)))
                     for v in bird.vertices]
    return bird


def sign_face(collection):
    # Packed preview of the same canvas that is repainted per junction in-game.
    panel = Part('Route preview')
    panel.faces.append(tuple(panel.point(Vector((x,y,.177)),rgb('ffffff'))
                       for x,y in [(-1.74,1.685),(1.74,1.685),(1.74,2.555),(-1.74,2.555)]))
    panel.create(collection,image_path=SOURCE.with_name('wayfinder-face.png'),
                 uv_at=lambda x,y,z:(x/3.48+.5,(z-2.12)/.87+.5),emission=.08)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    frame = bpy.data.collections.new('Wayfinder')
    scene.collection.children.link(frame)
    lamp, glass = lantern()
    for part in (timber(),roof(),lamp,sparrow()):
        part.create(frame)
    summer_growth()
    glass.create(scene.collection, emission=1.5)
    sign_face(scene.collection)
    # A soft daylight rig for inspecting the standalone Blender asset.
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1080
    scene.world = bpy.data.worlds.new('Warm mist')
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (.6,.69,.79,1)
    scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value = .6
    # The foot extends below grade in-game. A matte floor catches its shadow
    # in the product render while staying out of the modelling viewport.
    profile = [(-14,0)] + [(2+3*sin(i*pi/24),3-3*cos(i*pi/24)) for i in range(13)] + [(5,14)]
    backdrop = bpy.data.meshes.new('Studio floor')
    backdrop.from_pydata([(x,y,z) for y,z in profile for x in (-16,16)], [],
                         [(i,i+1,i+3,i+2) for i in range(0,len(profile)*2-2,2)])
    for polygon in backdrop.polygons:
        polygon.use_smooth = True
    floor = bpy.data.objects.new('Studio floor',backdrop)
    scene.collection.objects.link(floor)
    surface = bpy.data.materials.new('Parchment')
    surface.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.68,.59,.42,1)
    floor.data.materials.append(surface)
    floor.select_set(False)
    floor.hide_set(True)
    focus = Vector((0,0,1.88))
    def aim(name, data, location):
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.location = location
        obj.rotation_euler = (focus-obj.location).to_track_quat('-Z','Y').to_euler()
        return obj
    lens = bpy.data.cameras.new('Portrait')
    lens.lens = 55
    scene.camera = aim('Portrait',lens,(2.36,-7.13,2.85))
    for name, pos, watts, tint in [
        ('Afternoon',(-4,-4,6),600,(1,.84,.62)),
        ('Skylight',(3,2,5),520,(.8,.93,1))]:
        data = bpy.data.lights.new(name,'AREA')
        data.energy = watts
        data.color = tint
        data.shape = 'DISK'
        data.size = 3.8
        aim(name,data,pos)
    # Open directly on the coloured model. Keep the game origin at ground level.
    from mathutils import Euler
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            view = area.spaces.active
            view.shading.type = 'MATERIAL'
            view.overlay.show_overlays = False
            view.region_3d.view_location = (0,0,1.86)
            view.region_3d.view_rotation = Euler((1.463,0,.23)).to_quaternion()
            view.region_3d.view_distance = 6.6
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE),compress=True)


def export():
    # Batch the static assemblies on export only, leaving the .blend editable.
    bpy.ops.object.select_all(action='DESELECT')
    parts = bpy.data.collections['Wayfinder'].objects
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    body = bpy.context.object
    body.name = 'Wayfinder_Frame'
    body.data.materials.clear()
    bpy.data.objects['Wayfinder_Glass'].select_set(True)
    # Match the neutral swatch reserved for stems by build_garage.export_ivy.
    garden = bpy.data.objects['Wayfinder_Ivy']
    uv = garden.data.uv_layers['Illustration'].data
    for face in garden.data.polygons:
        if face.material_index == 0:
            for i in face.loop_indices:
                uv[i].uv = (12/1024,12/512)
    garden.data.materials.clear()
    garden.select_set(True)
    result = bpy.ops.export_scene.gltf(
        filepath=str(GAME), export_format='GLB', use_selection=True,
        export_yup=True, export_animations=False, export_materials='NONE',
        export_texcoords=True, export_vertex_color='ACTIVE')
    if 'FINISHED' not in result:
        raise RuntimeError('Wayfinder export failed')


if __name__ == '__main__':
    if '--export-only' in sys.argv:
        bpy.ops.wm.open_mainfile(filepath=str(SOURCE))
    else:
        build()
    export()
