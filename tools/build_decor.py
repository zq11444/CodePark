"""Build with blender -b --factory-startup -P tools/build_decor.py.
Re-export edited masters with blender -b resources/decor/meadow.blend -P tools/build_decor.py -- --export-only.
The browser places each mesh by its local origin. Pushable props use a unit box.
"""
from math import pi, cos, sin
from pathlib import Path
import sys
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_parts import Part, rgb, FRONT, FLAT, SIDE, X, Y, Z

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'resources/decor/meadow.blend'
GLB = ROOT / 'assets/environment/meadow-decor.glb'
OAK, PINE, DARK, CREAM = '975233', 'e8a960', '522e26', 'fff0c9'
TEAL, SLATE, TILE, GOLD = '39746b', '35454b', 'c34f34', 'ffb735'


def rings(part, levels, colors, count=12):
    """Y/radius cross sections with alternating stave colours."""
    for (y, r), (yy, rr) in zip(levels, levels[1:]):
        for i in range(count):
            c = rgb(colors[i % len(colors)])
            def point(j, h, radius):
                a = (j-.5)*2*pi/count
                return part.point(Vector((sin(a)*radius, h, cos(a)*radius)), c)
            part.faces.append((point(i,y,r), point(i+1,y,r), point(i+1,yy,rr), point(i,yy,rr)))


def patch(part, center, u, v, w, h, color):
    # Flush details need only an outward face.
    part.faces.append(tuple(part.point(Vector(center)+u*(sx*w/2)+v*(sy*h/2), rgb(color))
                            for sx,sy in [(-1,-1),(1,-1),(1,1),(-1,1)]))


def cargo():
    box = Part('Crate')
    box.box(0,0,0,.89,.89,.89,DARK)
    for u,v in (FRONT, SIDE, FLAT):
        n = u.cross(v)
        for s in (-1,1):
            face = n*(s*.454)
            for i,c in enumerate(('bd7441','d68947','cb7840','e29851')):
                patch(box,face+u*((i-1.5)*.198),u*s,v,.188,.81,c)
            for t in (-1,1):
                box.panel(face+u*(t*.435),.115,.99,.072,PINE,plane=(u,v))
                box.panel(face+v*(t*.433),.75,.113,.076,'f2bb73',plane=(u,v))
            box.panel(face+n*(s*.026),1.02,.104,.037,'ffcb82',
                      plane=((u+v).normalized(),(v-u).normalized()))
    barrel = Part('Barrel')
    rings(barrel,[(-.5,.397),(-.45,.425),(0,.5),(.45,.425),(.5,.397)],
          ['995334','bd703e','a25a32','ce8042'])
    for s in (-1,1):
        barrel.disc((0,s*.485,0),.398,.03,'cf8041',FLAT,12)
        for x in (-.19,0,.19):
            barrel.box(x,s*.499,0,.014,.002,.67,DARK)
        for h,r in ((.415,.449),(.21,.486)):
            barrel.disc((0,s*h,0),r,.065,SLATE,FLAT,12)
    bale = Part('Bale')
    bale.box(0,0,0,.984,.958,.958,'e89b30',.092)
    for u,v,depth in [(X,Y,.483),(X,-Z,.483),(-Z,Y,.496)]:
        for s in (-1,1):
            for i in range(13):
                stripe = u.cross(v)*(depth*s) + v*((i-6)*.057)
                c = ['ffcd63','efaf3f','fac454','f4ae35','ffd761'][i%5]
                patch(bale,stripe,u*s,v,.75,.058,c)
                patch(bale,stripe+u*(.27*sin(i*8))+u.cross(v)*(.003*s),
                      u*s,v,.125+.053*cos(i),.017,CREAM)
    for s in (-1,1):
        bale.box(.272*s,0,0,.042,.999,.999,'805031')
    return box, barrel, bale


def windmill():
    tower, rotor, glass = Part('Mill'), Part('Sails'), Part('MillGlass')
    rings(tower,[(-.81,2.43),(.66,2.43),(.83,2.26)],['8d7761','a98967','a48c70'])
    rings(tower,[(.8,2.26),(6.75,1.64)],['ffe7b0','ffedc5','f6e0b4'])
    for h,r in ((.82,2.34),(3.17,2.12),(6.36,1.82),(6.7,2.11)):
        tower.disc((0,h,0),r,.18,DARK,FLAT,12)
    for i in range(12):
        a = (i+.5)*pi/6
        radial = Vector((sin(a),0,cos(a)))
        tower.rod(radial*2.26+Y*.83, radial*1.65+Y*6.55,.093,OAK,6)
    for i in range(5):
        h, r = 6.78+i*.47, 2.19-i*.41
        rings(tower,[(h,r),(h+.51,r-.44)],['a43425','d35a34','bf452b'],16)
        tower.disc((0,h,0),r,.075,'863025',FLAT,16)
    tower.disc((0,9.17,0),.19,.33,GOLD,FLAT,10)
    tower.rod((0,9,0),(0,10.36,0),.05,DARK)
    tower.solid((0,10.02,0),lambda _: [(0,-.31),(1.44,.09),(0,.31)],.07,TILE)
    for i in range(4):
        a = i*pi/2
        u,n = Vector((cos(a),0,-sin(a))),Vector((sin(a),0,cos(a)))
        plane = (u,Y)
        def panel(x,h,z,w,b,c,d=.1):
            tower.panel(u*x+Y*h+n*z,w,b,d,c,plane=plane)
        if i==0:
            panel(0,1,2.27,1.45,2.5,DARK,.34)
            panel(0,1,2.47,1.19,2.28,TEAL)
            for k in (-1,1):
                panel(0,1+k*.62,2.54,1.2,.102,OAK)
            tower.disc(u*.39+Y*1.03+n*2.58,.085,.12,GOLD,plane,8)
        panel(0,4.52,1.85,1,1.54,DARK,.34)
        glass.panel(n*2.032+Y*4.52,.77,1.23,.07,'ffd27c',plane=plane)
        for w,h in ((.085,1.28),(.81,.086)):
            panel(0,4.52,2.081,w,h,DARK)
        for k in (-1,1):
            panel(k*.642,4.52,1.98,.285,1.36,TEAL)
        panel(0,3.75,2.04,1.49,.13,OAK,.41)
    tower.rod((0,6.08,1.44),(0,6.08,2.7),.219,DARK)
    for i in range(4):
        a=i*pi/2
        u,v=Vector((cos(a),sin(a),0)),Vector((-sin(a),cos(a),0))
        rotor.panel(v*2.39,.135,4.79,.16,DARK,plane=(u,v))
        rotor.solid((0,0,0),lambda _: [(.05,1.16),(.78,1.16),(1.18,4.66),(.05,4.66)],
                    .061,CREAM,(u,v))
        rotor.rod(v*1.16+u*.78,v*4.66+u*1.18,.05,OAK,6)
        for j in range(6):
            w=.85+j*.079
            rotor.panel(u*(w*.478)+v*(1.16+.7*j),w,.081,.124,OAK,plane=(u,v))
        rotor.panel(u*.608+v*4.41,1.04,.24,.074,TILE,plane=(u,v))
    for z,r,c in ((0,.48,DARK),(.15,.36,PINE),(.283,.17,GOLD)):
        rotor.disc((0,0,z),r,.24,c,FRONT,12)
    return tower, rotor, glass


def campsite():
    tent, light = Part('Camp'), Part('CampGlass')
    # The fabric skirt extends into the grass at the downhill corners.
    tent.solid((0,0,-1.64),lambda _: [(-2,-.17),(2,-.17),(0,2.91)],.08,'f3b253')
    tent.solid((0,0,-1.58),lambda _: [(-2,-.17),(2,-.17),(0,2.91)],.04,'673529')
    tent.box(0,.024,0,3.84,.15,3.32,DARK)
    for s in (-1,1):
        slope = Vector((2*s,-3.08,0)).normalized()
        tent.panel((s,1.37,0),3.72,3.38,.076,'f3b253',plane=(slope,Z))
        flap=[(s*1.14,-.08),(s*2,-.08),(0,2.99),(0,2.45)]
        tent.solid((0,0,1.69),lambda _: flap if s>0 else flap[::-1],.055,'e98a32')
        tent.box(.52*s,.22,.16,.93,.24,2.68,TEAL if s>0 else 'c56332',.085)
        tent.box(.52*s,.42,-.78,.76,.18,.54,CREAM,.074)
        tent.rod((.12*s,.38,1.15),(.92*s,.38,1.15),.18,'72b09d' if s>0 else 'dd7435',10)
    for s in (-1,1):
        tent.rod((0,2.95,1.78),(s*2.09,-.13,1.78),.056,DARK)
        tent.rod((0,2.91,-1.7),(s*2.07,-.13,-1.7),.068,DARK)
        tent.rod((0,2.51,1.78),(s*1.18,.06,1.78),.112,CREAM)
        tent.rod((s*1.5,.83,1.51),(s*2.8,.08,1.97),.018,CREAM)
        tent.rod((s*2.8,-.17,1.97),(s*2.8,.31,1.97),.064,OAK)
        for z in (-1.36,1.36):
            tent.rod((0,2.98,z),(s*2.05,-.12,z),.07,TILE,6)
    tent.rod((0,2.95,-1.89),(0,2.95,1.92),.083,TILE)
    for i in range(10):
        for j in range(6):
            patch(tent,((i-4.5)*.356,.084,3.15+(j-2.5)*.356),X,-Z,.356,.356,
                  [CREAM,'e98b6c','b54034'][i%2+j%2])
    tent.box(0,.033,3.15,3.56,.094,2.136,'863328')
    for k in range(18):
        tent.box((k-8.5)*.19,.07,4.26,.063,.02,.13,CREAM)
    # Picnic hamper, flask, cups and a little camping lantern.
    tent.box(-1,.36,3.29,.86,.55,.64,OAK,.065)
    for j in range(5):
        tent.box(-1,.167+.098*j,3.29,.88,.054,.66,PINE,.018)
    tent.box(-1,.665,3.29,.92,.09,.693,'df9746',.032)
    for s in (-1,1):
        tent.box(-1+s*.268,.414,3.29,.075,.604,.711,DARK)
    tent.disc((.8,.42,3.8),.155,.67,TEAL)
    tent.disc((.8,.81,3.8),.158,.14,CREAM)
    for x in (.23,1.25):
        tent.disc((x,.2,3.58),.127,.224,CREAM)
        tent.disc((x,.316,3.58),.108,.015,DARK)
        tent.rod((x+.112,.27,3.58),(x+.21,.26,3.58),.016,CREAM)
        tent.rod((x+.21,.26,3.58),(x+.2,.17,3.58),.016,CREAM)
        tent.rod((x+.2,.17,3.58),(x+.107,.16,3.58),.016,CREAM)
    tent.rod((0,2.92,1.91),(0,2.23,1.91),.022,DARK)
    for y in (1.79,2.26):
        tent.disc((0,y,1.91),.203,.094,SLATE)
    light.disc((0,2.03,1.91),.151,.421,'ffbd57',FLAT,8)
    for s in (-1,1):
        tent.box(s*.158,2.03,1.91,.027,.48,.028,SLATE)
    # Split-rail fence along the back of the clearing.
    for i in range(5):
        x=(i-2)*2
        tent.box(x,.52,-2.8,.21,1.55,.21,OAK,.024)
        tent.box(x,1.27,-2.8,.245,.082,.245,PINE)
    for y in (.48,.98):
        tent.box(0,y,-2.67,8.04,.173,.105,'c88449',.024)
    return tent,light


def build():
    if bpy.data.filepath:
        raise RuntimeError('Use --export-only for existing assets')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    SOURCE.parent.mkdir(exist_ok=True)
    for name, parts, origin in [('Supplies',cargo(),(-3,-6,.5)),
                                ('Windmill',windmill(),(-7,0,0)),
                                ('Campsite',campsite(),(4,0,0))]:
        group=bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(group)
        for i, part in enumerate(parts):
            obj=part.create(group)
            obj.location=origin
            if name=='Supplies':
                obj.location.x += i*1.6
            if obj.name=='Sails':
                obj.location += Vector((0,-2.7,6.08))
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.shading.color_type='VERTEX'
            space.overlay.show_overlays=False
            space.region_3d.view_distance=24
            space.region_3d.view_location=(-2,0,3)
            space.region_3d.view_rotation=Vector((1,5,-1.4)).to_track_quat('-Z','Y')
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE),compress=True)


if __name__=='__main__':
    if '--export-only' not in sys.argv:
        build()
    bpy.ops.export_scene.gltf(filepath=str(GLB), export_format='GLB',export_animations=False,
        export_materials='NONE',export_vertex_color='ACTIVE',export_normals=False)

