"""blender -b --factory-startup -P tools/build_vehicles.py
After editing the named masters (not their .001 linked copies):
blender -b resources/vehicles/meadow-cars.blend -P tools/build_vehicles.py -- --export-only
Y-up design coordinates, +Z forward. Export one wheel and lens per type;
the browser mirrors their placement and uses the driving spec for the axles.
"""
from pathlib import Path
from math import pi, cos, sin
import sys
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_parts import Part, rgb, FRONT, SIDE, FLAT

ROOT = Path(__file__).resolve().parents[1]
INK, RUBBER, STEEL, CREAM, GOLD = '223042', '242337', '94b1b6', 'fff0cf', 'ffbd56'
# width of shell, half length, wheel radius/width, track/2, axle/2, waist, glass height, paint
CARS = {
    'classic': (1.94, 1.85, .40, .30, 1.02, 1.1, 1.07, .60, 'f85540'),
    'offroad': (2.34, 2.25, .62, .42, 1.22, 1.42, 1.51, .77, '85a85b'),
    'sport': (2.28, 2.05, .36, .40, 1.12, 1.28, .86, .41, '3286ee'),
    'camper': (2.16, 2.40, .44, .32, 1.02, 1.55, 1.31, .71, '59cdb6')
}


def shell(part, layers):
    """Loft rounded horizontal sections, keeping broad flat paint facets."""
    for j, (y, w, back, nose, r, tint) in enumerate(layers):
        ring = []
        for k, (sx, sz) in enumerate(((1,-1),(-1,-1),(-1,1),(1,1))):
            for n in range(4):
                a = (k + n/3)*pi/2
                x = sx*(w/2-r) + r*cos(a)
                z = (nose if sz > 0 else back) - sz*r - r*sin(a)
                ring.append(part.point(Vector((x,y,z)), rgb(tint)))
        if j:
            for i in range(len(ring)):
                part.faces.append((prev[i-1],prev[i],ring[i],ring[i-1]))
        else:
            part.faces.append(tuple(reversed(ring)))
        prev = ring
    part.faces.append(tuple(ring))


def wheel(part, r, d, jeep, sport):
    part.disc((0,0,0),r,d,RUBBER,SIDE,20,.045)
    for s in (-1,1):
        face = s*(d/2-.011)
        def disc(scale, depth, tint):
            part.disc((face+s*depth,0,0),r*scale,.018,tint,SIDE,16)
        disc(.81,0,'393947')
        disc(.69,.008,STEEL if jeep or sport else CREAM)
        disc(.53,.016,INK if sport or jeep else STEEL)
        for j in range(6):
            a = j*pi/3
            part.disc((face+s*.026,r*.39*cos(a),r*.39*sin(a)),r*.085,.012,
                      STEEL if sport else INK,SIDE,6)
        disc(.235,.032,GOLD if jeep else CREAM)
    if jeep:
        for j in range(16):
            a = j*pi/8
            part.panel((0,r*.947*cos(a),r*.957*sin(a)),d+.025,.14,.036,'373444',
                       plane=(Vector((1,0,0)),Vector((0,sin(a),-cos(a)))))


def coach(name, w, length, r, d, track, axle, belt, glass, paint):
    jeep, sport, bus = name=='offroad', name=='sport', name=='camper'
    trim = INK if jeep or sport else CREAM
    top = belt+glass
    back, front, rake = {
        'classic':(-1.39,.79,.34), 'offroad':(-1.74,.86,.19),
        'sport':(-1.50,1.13,.69), 'camper':(-2.22,2.24,.14)
    }[name]
    half = length-.12
    rad = .14 if jeep else .28
    base = r*1.02
    body = Part(name+'_Body')
    shell(body, [
        (base,w-.21,-half+.08,half-.08,rad,INK),
        (base+.1,w,-half,half,rad,paint),
        (belt-.14,w,-half,half,rad,paint),
        (belt-.045,w-.055,-half+.04,half-.04,rad,paint),
        (belt,w-.18,-half+.13,half-.12,rad,'7de4c6' if bus else paint)])
    # A continuous band of shaded glass. The colour break is the sky reflection.
    taper = .09 if bus or jeep else .22
    def window(t):
        return w-.13-taper*t, back+rake*t*.8, front-rake*t
    panes = []
    for t,tint in [(0,'112438'),(.48,'223d54'),(.49,'375c70'),(.93,'588495'),(1,'284258')]:
        panes.append((belt+t*glass,*window(t),.175,tint))
    shell(body,panes)
    # Painted glints and a wiper follow the exact rake of each pane.
    for end in (-1,1):
        dz = -rake if end==1 else rake*.8
        edge = front if end==1 else back
        def pane(x, t, lift=.009):
            return Vector((x,belt+t*glass,edge+end*lift+t*dz))
        for x, stripe in [(-.26,.082),(-.185,.028)]:
            pts = [(x*w,.11),(x*w+stripe,.11),(x*w+stripe+.21,.9),(x*w+.21,.9)]
            if end<0:
                pts.reverse()
            body.faces.append(tuple(body.point(pane(x,t),rgb('658494' if t>.5 else '304961'))
                                    for x,t in pts))
        if end<0 and not sport:
            body.rod(pane(-.29,.087,.024),pane(.25,.155,.024),.016,INK,6)
            body.disc(pane(-.29,.087,.024),.036,.035,INK,FRONT,10)
        body.rod(pane(-w*.394,.018),pane(w*.394,.018),.025,INK,6)
    rw, rear, nose = window(1)
    roof = '475347' if jeep else paint if sport else CREAM
    shell(body,[(top-.025,rw+.045,rear-.04,nose+.04,.19,trim),
                (top+.04,rw+.08,rear-.06,nose+.06,.19,roof),
                (top+.12,rw-.13,rear+.045,nose-.045,.2,roof)])
    for s in (-1,1):
        # Pillars trace the slope at the corners of the window band.
        for end in (1,2):
            def corner(t):
                width,b,f = window(t)
                return (s*(width/2-.048),belt+t*glass,b+.05 if end==1 else f-.05)
            body.rod(corner(0),corner(1),.093,trim,8)
        for z in ([-1.09,0,1.01] if bus else [-.34]):
            body.rod((s*window(0)[0]/2,belt,z),(s*rw/2,top,z),.05,trim,6)
        # Door brightwork, mirrors and steps
        body.box(s*w/2,belt-.135,0,.028,.038,2*(half-rad),trim)
        body.box(s*(w/2+.015),belt-.225,-.12,.04,.052,.23,STEEL,.009)
        body.box(s*(w/2+.042),belt+.09,nose-.1,.205,.054,.085,INK)
        body.panel((s*(w/2+.134),belt+.143,nose-.1),.163,.143,.114,trim,.045)
        body.panel((s*(w/2+.134),belt+.143,nose-.161),.138,.105,.015,'55788a',.04)
        body.box(s*w/2,base+.036,0,.15,.10,2*(axle-r-.07),INK,.023)
        if bus:
            # A mountain and sun badge in the same colours as the trail signs.
            body.disc((s*(w/2+.012),.895,-.59),.219,.036,CREAM,SIDE,20)
            body.disc((s*(w/2+.034),.972,-.65),.066,.018,'ff884e',SIDE,12)
            body.solid((s*(w/2+.047),.895,-.59),
                       lambda _: [(-.179,-.094),(-.048,.103),(.019,.011),(.08,.072),(.175,-.094)],
                       .017,'256866',SIDE)
        for z in (-axle,axle):
            # Dark wheel wells with raised painted lips.
            for i in range(9):
                a = pi*(i+.5)/9
                u = Vector((0,cos(a),-sin(a)))
                body.panel((s*(track+d*.32),r+sin(a)*(r+.065),z+cos(a)*(r+.065)),
                           d*.76,(r+.1)*.36,.091,INK if jeep else paint,
                           plane=(Vector((1,0,0)),u))
    # Nose and rear valance
    bumper = base+(.052 if sport else .12)
    for s in (-1,1):
        body.panel((0,bumper,s*(length-.102)),w+.035,.175,.204,trim,.061,bevel=.024)
        body.box(0,bumper-.034,s*(length-.009),w-.18,.043,.022,STEEL)
    ly = (belt+base)*.5+.031
    body.panel((0,ly,half+.01),w*.47,.245 if not sport else .14,.052,INK,.06)
    if jeep:
        for i in range(-3,4):
            body.box(i*.133,ly,half+.044,.043,.22,.04,STEEL)
    else:
        body.box(0,ly,half+.05,w*.42,.031,.036,STEEL)
    body.disc((0,ly,half+.081),.076,.026,GOLD,FRONT,10)
    plate_y = ly if sport else ly-.048
    plate_z = -length+.022 if jeep else -half-.02
    if jeep:
        plate_y = bumper+.024
    body.panel((0,plate_y,plate_z),.60,.21,.055,INK,.04)
    body.panel((0,plate_y,plate_z-.034),.54,.158,.028,'ffdc88',.02)
    for x in (-.16,-.086,.031,.098,.166):
        body.box(x,plate_y,plate_z-.052,.031,.085,.015,INK)
    if not (sport or jeep):
        body.box(0,belt-.14,-half-.016,.43,.046,.052,STEEL,.008)

    if jeep or bus:
        for z in (-.9,.51):
            body.box(0,top+.188,z,rw,.085,.105,INK,.015)
        if bus:
            body.panel((0,top+.29,-.06),.72,3.54,.149,'ff784c',.352,FLAT,.045)
            body.box(0,top+.37,-.06,.085,.018,3.28,CREAM)
            for z in (-.9,.51):
                body.box(0,top+.39,z,.72,.031,.074,'744531')
            body.rod((0,belt,front),(0,top,nose),.045,CREAM,6)
        else:
            for x in (-.77,.77):
                body.box(x,top+.25,-.35,.078,.12,2.04,INK,.014)
            body.panel((.23,top+.39,-.42),1.11,.36,1.23,'bf733a',.065,bevel=.05)
            for x in (-.13,.59):
                body.box(x,top+.39,-.42,.078,.39,1.25,'55382b')
            body.disc((0,1.52,-half+.065),.485,.314,RUBBER,FRONT,20,.054)
            body.disc((0,1.52,-half-.10),.314,.04,STEEL,FRONT,16)
            body.disc((0,1.52,-half-.123),.195,.032,INK,FRONT,12)
            for i in range(6):
                a = pi*i/3
                body.disc((.25*cos(a),1.52+.25*sin(a),-half-.124),.038,.015,INK,FRONT,8)
            body.disc((0,1.52,-half-.145),.085,.017,GOLD,FRONT,12)
    elif sport:
        for s in (-1,1):
            body.box(s*.69,belt+.135,-1.73,.082,.36,.14,INK)
            body.box(s*.24,belt+.003,1.46,.148,.009,.69,CREAM)
            body.box(s*.24,top+.131,(rear+nose)/2,.148,.024,nose-rear-.08,CREAM)
            body.disc((s*.69,base-.03,-half-.08),.078,.129,STEEL,FRONT,10)
            body.disc((s*.69,base-.03,-half-.15),.059,.018,INK,FRONT,10)
        body.box(0,belt+.33,-1.73,2.09,.097,.326,INK,.036)
    else:
        # Small hatch visor and enamel badge
        body.panel((0,top+.028,rear-.075),1.58,.084,.178,CREAM,.039)
        body.disc((0,belt-.205,-half-.044),.048,.046,GOLD,FRONT,10)
    parts = [(body,(0,0,0))]
    tire = Part(name+'_Wheel')
    wheel(tire,r,d,jeep,sport)
    parts.append((tire,(track,r,axle)))
    for face,role in [(1,'Head'),(-1,'Tail')]:
        lens = Part(name+'_'+role)
        x = w*.354
        y = ly+.02
        color = 'fff1be' if face==1 else 'ff3340'
        if sport:
            lens.panel((0,0,0),.416,.087,.046,color,.039)
        else:
            lens.disc((0,0,0),.147 if face==1 else .112,.055,color,FRONT,16,.014)
        for s in (-1,1):
            center = (x*s,y,face*(half+.009))
            if sport:
                body.panel(center,.49,.149,.089,INK,.067)
            else:
                body.disc(center,.183 if face==1 else .146,.104,trim,FRONT,16,.018)
                if face==-1:
                    body.disc((x*s,y+.001,face*(half+.062)),.13,.017,INK,FRONT,16)
                    body.disc((s*(x-.209),y,-half-.026),.059,.055,GOLD,FRONT,10)
        parts.append((lens,(x,y,face*(half+.074))))
    return parts


def build():
    if bpy.data.filepath:
        raise RuntimeError('Use a fresh scene to build, or --export-only for existing assets')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    for i,(name,dimensions) in enumerate(CARS.items()):
        group = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(group)
        for part, (x,y,z) in coach(name,*dimensions):
            obj = part.create(group)
            obj.location = (x+i*3.65,-z,y)
            if x:
                for side, end in ([(-1,1),(1,-1),(-1,-1)] if part.name.endswith('Wheel') else [(-1,1)]):
                    copy = obj.copy()
                    group.objects.link(copy)
                    copy.location = (side*x+i*3.65,-end*z,y)
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.color_type = 'VERTEX'
            space.region_3d.view_location = (5.4,0,1)
            space.region_3d.view_distance = 15
            space.region_3d.view_rotation = Vector((4,12,-5)).to_track_quat('-Z','Y')
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'resources/vehicles/meadow-cars.blend'),compress=True)


def export_kit():
    bpy.ops.object.select_all(action='DESELECT')
    for name in CARS:
        offset = bpy.data.objects[name+'_Body'].location.copy()
        for role in ('Body','Head','Tail','Wheel'):
            obj = bpy.data.objects[name+'_'+role]
            obj.location -= offset
            obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'assets/vehicles/meadow-cars.glb'),
        use_selection=True, export_format='GLB', export_animations=False,
        export_materials='NONE', export_vertex_color='ACTIVE', export_normals=False,
        export_extras=True)


if __name__ == '__main__':
    if '--export-only' not in sys.argv:
        build()
    export_kit()

