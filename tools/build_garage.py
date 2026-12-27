"""Build the CodePark drive-through service garage. Layout uses game metres, Y up."""
import sys
from random import Random
from pathlib import Path
from math import cos, sin, pi

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_parts import garden_details, FLAT, FRONT, SIDE, X, Y, Z, Part, rgb

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "resources/garage/codepark-garage.blend"
GLB = ROOT / "assets/environment/codepark-garage.glb"
FLOOR = GLB.with_name("concrete_floor_worn_001_diff_1k.jpg")
CREAM, WHITE, GOLD = "ffe3ac", "fff6da", "ffb32e"
RED, CHERRY, WINE = "f14532", "d82e23", "941f20"
MINT, TEAL, DEEP = "92b588", "477a60", "522d1e"
INK, STEEL, METAL = "342622", "796957", "aec5c1"
OAK = "9d5732"
TIRE = "202433"


def forecourt():
    # Poured apron, recessed joints and flush paint under the car shadow.
    floor.panel((0,-.089,0), 14, 12.4, .2, "ffe7bc", .57, FLAT, .045)
    for x in (-3.57, 3.57):
        paint.box(x,.012,0,.022,.002,12.28,STEEL)
    for z in (-3.23, .08, 3.37):
        paint.box(0,.012,z,13.89,.002,.02,STEEL)
    for s in (-1, 1):
        for k in range(-4, 5):
            paint.box(3.2*s,.014,k*.885,.12,.002,.51,WHITE)
        for k in range(-2, 3):
            paint.box(k*.85,.014,4.8*s,.49,.002,.12,WHITE)
        for side in (-1, 1):
            paint.box(side*3.17,.0145,s*4.42,.18,.002,.94,GOLD)
            paint.box(side*2.73,.0145,s*4.8,.7,.002,.18,GOLD)
            # Entry chevrons sit outside the activation box.
            for k in range(2):
                u = Vector((.86*side,0,.32*s))
                a = Vector((0,.015,(5.13+k*.38)*s))
                paint.panel(a+u*.5,u.length,.135,.002,GOLD,plane=(u.normalized(),Y.cross(u).normalized()))
        paint.box(5.46*s,.014,0,.39,.003,2.28,STEEL)
        for k in range(14):
            paint.box(5.46*s,.017,k*.148-.962,.29,.003,.062,INK)


def canopy():
    rng = Random(417)
    # Two overlapping slopes and a line of barrel ridge caps.
    crest = Vector((0,7.39,-.34))
    for s in (-1,1):
        down = Vector((s,-.417,0)).normalized()
        up = Vector((.417*s,1,0)).normalized()
        axes = (down,-Z*s)
        roof.panel(crest+down*3.78,7.65,8.78,.165,DEEP,plane=axes)
        for k in range(-5,6):
            roof.panel(crest+down*3.78-up*.164+Z*(k*.85),7.68,.17,.235,OAK,plane=axes)
        for j in range(17):
            for k in range(-10,11):
                p = crest+down*(.225+.445*j+rng.uniform(-.019,.019))+Z*(k*.424)
                p += up*(.13+rng.uniform(-.012,.012))
                c = rng.choice(("c24d2c","e46632","cf532a","ec7738","b64829","da6236"))
                # Raised leading edges keep the courses distinct at grazing angles.
                slope = (down+up*.088).normalized()
                roof.panel(p,.536,.419,.092,c,plane=(slope,-Z*s))
                roof.panel(p+slope*.231+up*.043,.063,.404,.048,"a84024",plane=(slope,-Z*s))
        for z in (-4.325,4.325):
            roof.panel(crest+down*3.782+Z*z-up*.118,7.73,.225,.265,OAK,plane=axes,bevel=.026)
        roof.box(6.81*s,4.337,-.34,.21,.27,8.84,DEEP,.026)
    for k in range(-9,10):
        roof.disc((0,7.535,-.34+k*.474),.206,.492,"d35c2c",FRONT,10,.018)
    # Two-sided half-timber gables, round attic window and suspended sign.
    for side in (-1,1):
        u = X*side
        plane = (u,Y)
        def at(x,y,d):
            return Vector((side*x,y,-.34+side*d))
        roof.solid(at(0,4.21,3.85),lambda _: [(-6.89,0),(6.89,0),(0,3.054)],.21,CREAM,plane)
        roof.panel(at(0,4.135,3.87),13.81,.32,.48,DEEP,plane=plane,bevel=.029)
        for j in range(-4,5):
            h=2.97-.61*abs(j)
            roof.panel(at(j*1.456,4.2+h/2,3.973),.18,h,.16,OAK,plane=plane)
        for s in (-1,1):
            roof.panel(at(s*4.57,4.825,4.035),1.45,.148,.119,OAK,
                       plane=((u*s+Y).normalized(),(Y-u*s).normalized()*s))
            roof.panel(at(s*2.186,5.49,4.174),.084,.712,.093,INK,plane=plane)
            roof.panel(at(s*2.186,5.803,4.07),.285,.174,.514,OAK,plane=plane)
        for r,d,c in ((.595,4.018,DEEP),(.49,4.089,OAK)):
            roof.disc(at(0,6.34,d),r,.163,c,plane,32)
        neon.disc(at(0,6.34,4.18),.402,.047,"ffcb69",plane,32)
        for w,h in ((.841,.062),(.062,.839)):
            roof.panel(at(0,6.34,4.23),w,h,.082,DEEP,plane=plane)
        roof.panel(at(0,4.878,4.157),6.25,1.389,.271,DEEP,.188,plane,.029)
        letters.panel(at(0,4.878,4.304),6.066,1.204,.098,"ffe2a4",.14,plane,.014)
        roof.text("GARAGE",at(0,4.89,4.392),4.55,.862,.064,"5d2b18",plane,font=font)
        for s in (-1,1):
            roof.disc(at(2.677*s,4.89,4.395),.077,.047,OAK,plane,8)
    for z in (-3.36,2.89):
        roof.box(-.38,4.136,z,12.79,.312,.376,OAK,.039)
    # Warm pendant lights tucked up into the rafters.
    for x in (-2.42,2.42):
        roof.box(x,6.16,-.34,.18,.328,7.98,OAK)
        for z in (-2.14,1.46):
            roof.rod((x,6.14,z),(x,4.61,z),.034,INK)
            lantern(roof,x,4.318,z,.266)
        lamps.lamps.extend((x,4.03,-.34))


def lantern(part,x,y,z,r):
    for dy,w,c in ((-1,.98,INK),(1,1.22,DEEP),(1.29,.73,OAK)):
        part.disc((x,y+r*dy,z),w*r,.092,c,FLAT,8)
    lamps.disc((x,y,z),.86*r,1.92*r,"ffcf70",FLAT,8,.025)
    for a in range(4):
        dx,dz = r*.646*cos(a*pi),r*.646*(1 if a<2 else -1)
        part.rod((x+dx,y-r,z+dz),(x+dx,y+r,z+dz),.019,INK,6)


def posts():
    for x in (-6.29,5.53):
        columns.box(x,4.171,-.34,.435,.45,8.263,OAK,.034)
        for z in (-3.36,2.89):
            columns.collider(x,z,.86,.86)
            for i,c in enumerate(("998267","c09e76","dfbe8f")):
                columns.box(x,.176+i*.311,z,.861-.049*i,.32,.861-.049*i,c,.044)
            columns.box(x,2.467,z,.473,3.16,.48,OAK,.032)
            for y,w in ((1.051,.553),(3.853,.636)):
                columns.box(x,y,z,w,.176,w,DEEP,.016)
            for s in (-1,1):
                columns.rod((x,3.125,z),(x+s*(.39 if x<0 and s<0 else .967),4.098,z),.128,OAK,6)
                columns.rod((x,3.263,z),(x,4.109,z+s*.74),.103,OAK,6)
            if x>0:
                sign=1 if z>0 else -1
                columns.rod((x,3.33,z),(x-.649,3.33,z+sign*.348),.042,INK)
                lantern(columns,x-.649,3.022,z+sign*.348,.203)


def spanner(part, origin, across, up, size, color):
    # Use a continuous silhouette, including the negative space in the jaw.
    p = Vector(origin)
    v = (across*.66 + up*.75).normalized()
    u = (across*.75 - up*.66).normalized()
    jaw = [(.339*cos(t), .465 + .339*sin(t))
           for t in [pi*(.69+1.62*k/24) for k in range(25)]]
    jaw += [(.165,.75), (.165,.439), (0,.353), (-.165,.439), (-.165,.75)]
    part.solid(p,lambda _: [(x*size,y*size) for x,y in jaw],.086*size,color,(u,v))
    part.panel(p-.076*v*size,.224*size,.635*size,.078*size,color,.028*size,(u,v))
    # A box end with a hexagonal recess.
    q = p-v*(.536*size)
    part.disc(q,.258*size,.095*size,color,(u,v),24)
    tower.disc(q+u.cross(v)*.054,.132*size,.018,WINE,(u,v),6)


def pylon():
    # A brick flue over the workshop, and a double-faced trade sign under the eave.
    x,z=-4.997,-2.34
    tower.box(x,6.539,z,.82,3.19,.82,"b45b38",.037)
    for j in range(11):
        tower.box(x,5.67+j*.235,z,.838,.032,.838,"dc9665")
        for s in (-1,1):
            offset=.188*(-1)**j
            tower.box(x+s*.412,5.784+j*.235,z+offset,.021,.215,.029,"dc9665")
            tower.box(x+offset,5.784+j*.235,z+s*.412,.029,.215,.021,"dc9665")
    for y,w,h,c in ((7.264,1.07,.175,DEEP),(7.44,.86,.202,"b45b38"),(7.6,1.15,.136,"e6844b")):
        tower.box(x,y+.94,z,w,h,w,c,.024)
    tower.box(x,8.612,z,.637,.012,.637,INK)
    for s in (-1,1):
        u = -Z*s
        p = Vector((s*6.804,3.573,-.34))
        for k in (-1,1):
            tower.rod(p+Z*k*.41+Y*.69,p+Z*k*.41+Y*.84,.044,INK)
        for d,r,c in ((0,.843,DEEP),(.12,.777,CREAM),(.185,.689,CHERRY)):
            tower.disc(p+X*(d*s),r,.151,c,(u,Y),36,.02)
        spanner(badge,p+X*(s*.311),u,Y,.712,WHITE)


def flowers():
    rng=Random(298)
    leaf,flower = garden_details(green,rng)
    for s in (-1,1):
        for edge,count in ((-1,9),(1,6)):
            for i in range(count):
                x = edge*(6.864-i*.189)
                p = Vector((x,7.46-abs(x)*.417,-.34+s*4.495))
                for j in range(max(4,13-2*i+(3 if edge<0 else 0))):
                    q=p+Vector((.058*sin(j+i),-.133,-s*.035 if j<7 else 0))
                    green.rod(p,q,.025,"557029",5)
                    leaf(p,Vector(((-1)**j,-rng.uniform(.41,1.41),s*.34)),rng.uniform(.242,.416))
                    if rng.random()<.126:
                        flower(p+Z*s*.163)
                    p=q
    for z in (-.482,-1.83):
        shop.box(-4.468,1.211,z,.416,.37,1.199,"b65b36",.044)
        shop.box(-4.468,1.384,z,.468,.089,1.246,"ed9257",.019)
        for i in range(15):
            p = Vector((-4.362,1.407,z+rng.uniform(-.543,.543)))
            leaf(p,Vector((rng.uniform(-.65,.65),1,rng.uniform(-.46,.46))),rng.uniform(.21,.377))
            if i%3==0:
                flower(p+Y*rng.uniform(.155,.327)+X*.066)


def office():
    # Sage green service booth. The long, glazed side faces into the bay.
    x,z = -5.73,-.34
    shop.collider(x,z,2.13,5.55)
    for y,w,h,d,c in [(.23,2.13,.42,5.55,DEEP),(.85,2,1.04,5.49,TEAL),
                      (1.31,2.11,.12,5.54,CREAM),(2.42,1.99,2.14,5.41,CREAM),
                      (3.56,2.12,.38,5.56,OAK),(3.85,2.18,.24,5.62,DEEP)]:
        shop.panel((x,y,z),w,d,h,c,.145,FLAT,.012)
    for side in (-1,1):
        u = -Z*side
        normal = X*side
        def win(s,y,d):
            return Vector((x,y,z))+normal*d+u*s
        shop.panel(win(0,2.4,1.015),4.98,1.87,.095,DEEP,.08,(u,Y))
        for k in range(-2,3):
            if side == 1 and k == -2:
                continue
            shop.panel(win(.947*k,2.27,1.07),.883,1.38,.024,"244957",.026,(u,Y))
            shop.panel(win(.947*k,3.102,1.07),.884,.17,.024,"98ccc5",plane=(u,Y))
            # Reflected diagonal streaks on the green glass.
            for dx, w in ((-.078,.116),(.07,.045)):
                shop.solid(win(.947*k+dx,2.27,1.09),
                           lambda _: [(-w-.242,-.67),(w-.242,-.67),(w+.242,.67),(-w+.242,.67)],
                           .013,"356272",(u,Y))
        shop.panel(win(.575 if side == 1 else 0,1.37,1.055),
                   3.98 if side == 1 else 5.13,.101,.27,WHITE,plane=(u,Y))
        for k in range(-6,7):
            shop.panel(win(k*.365,.858,1.01),.036,.806,.021,DEEP,plane=(u,Y))
    # Door opens onto the clear strip between the booth and the parking line.
    shop.box(-4.635,1.743,1.54,.108,3.24,1.142,DEEP,.035)
    shop.box(-4.57,1.744,1.54,.054,3.09,1.013,MINT)
    shop.box(-4.533,2.31,1.54,.031,1.55,.845,INK)
    shop.box(-4.51,2.32,1.54,.024,1.393,.719,"366477")
    shop.box(-4.482,1.42,1.175,.131,.318,.072,CREAM,.023)
    shop.panel((-4.47,2.282,1.54),.758,.337,.072,CHERRY,.044,SIDE)
    letters.text("OPEN",(-4.425,2.29,1.54),.614,.16,.033,WHITE,SIDE,font=font)
    for side in (-1,1):
        z0 = z+side*2.73
        shop.box(x+.351,2.338,z0,1.043,1.522,.137,DEEP,.045)
        for i in range(8):
            shop.box(x+.351,1.743+i*.17,z0+side*.093,.909,.108,.164,MINT,.019)
    # A clock set into the end of the work bay.
    for r, x0, c in ((.424,-4.56,INK),(.372,-4.507,CREAM)):
        shop.disc((x0,2.61,-1.97),r,.09,c,SIDE,32)
    for a in (.95,-1.21):
        shop.rod((-4.45,2.61,-1.97),(-4.45,2.61+cos(a)*.268,-1.97+sin(a)*.268),.024,INK)
    shop.disc((-4.436,2.61,-1.97),.057,.04,RED,SIDE)


def tire_stack(x,z,count):
    tires.collider(x,z,1.19,1.19)
    for j in range(count):
        # A hollow casing with raised sidewall, circumferential tread and grooves.
        rings = []
        for r,h,c in ((.336,.015,INK),(.504,.015,TIRE),(.583,.072,TIRE),
                      (.589,.113,TIRE),(.577,.125,INK),(.577,.148,INK),
                      (.591,.157,TIRE),(.59,.237,TIRE),(.515,.298,TIRE),
                      (.435,.303,"414957"),(.419,.304,TIRE),(.344,.292,TIRE),(.325,.248,INK)):
            col = rgb(c)
            row = [tires.point(Vector((x+r*cos(k*pi/12),h+j*.292,z-r*sin(k*pi/12))),col)
                   for k in range(24)]
            rings.append(row)
        for a,b in zip([rings[-1]]+rings,rings):
            for i in range(24):
                tires.faces.append((a[i-1],a[i],b[i],b[i-1]))


def workshop():
    tire_stack(-5.94,4.45,4)
    tire_stack(-4.6,4.1,2)
    tire_stack(5.64,-4.85,3)
    # Red rolling tool cabinet with inset pulls and a timber work surface.
    x, z = -5.16,-4.98
    tools.collider(x,z,2.53,1.01)
    for dx in (-.91,.91):
        for dz in (-.35,.35):
            tools.disc((x+dx,.144,z+dz),.127,.175,INK,SIDE,12)
    tools.box(x,.74,z,2.39,1.049,.936,CHERRY,.065)
    tools.box(x,1.31,z,2.51,.11,1.016,"ce8751",.038)
    for j in range(4):
        tools.box(x,.405+.23*j,z-.47,2.17,.19,.051,RED)
        tools.box(x,.476+.23*j,z-.517,1.99,.042,.06,METAL)
    for j in range(3):
        px = x+.26+j*.30
        tools.box(px,1.581,z,.218,.44,.234,(GOLD,TEAL,RED)[j],.03)
        tools.box(px,1.59,z-.124,.21,.163,.016,CREAM)
        tools.disc((px,1.84,z),.075,.111,INK,FLAT,10)
    # Freestanding vintage petrol pump. Keep the side entrance clear.
    x, z = 5.7, 4.4
    tools.collider(x,z,1.36,1.08)
    for h,w,d,t,c in [(.121,1.36,1.08,.212,DEEP),(.255,1.23,.95,.12,METAL),
                      (.96,1.11,.79,1.34,CHERRY),(1.582,1.19,.86,.12,CREAM)]:
        tools.panel((x,h,z),w,d,t,c,.127,FLAT,.02)
    tools.panel((x,2.134,z),1.23,1.14,.813,RED,.222,FRONT,.061)
    for side in (1,-1):
        for off,r,c in ((.41,.483,INK),(.46,.427,METAL)):
            tools.disc((x,2.145,z+side*off),r,.056,c,FRONT,32)
        neon.disc((x,2.145,z+side*.50),.372,.056,CREAM,FRONT,32)
        for k in range(-4,5):
            a = k*pi/6
            u = Vector((cos(a),-sin(a),0))
            v = Vector((sin(a),cos(a),0))
            tools.panel(Vector((x,2.145,z+side*.536))+v*.304,.03,.085,.014,INK,plane=(u,v))
        tools.rod((x,2.145,z+side*.55),(x+.172,2.346,z+side*.55),.023,CHERRY)
        tools.disc((x,2.145,z+side*.56),.066,.038,INK,FRONT)
        tools.text("FUEL",(x,.97,z+side*.41),.862,.264,.028,CREAM,(side*X,Y),font=font)
        for k in range(3):
            tools.box(x,.54+.071*k,z+side*.402,.47,.033,.022,WINE)
    hose = [(.48,2.045),(.788,1.954),(.881,1.7),(.924,.684),(.88,.492),
            (.726,.451),(.623,.572),(.619,1.33),(.723,1.5)]
    for (a,h),(b,k) in zip(hose,hose[1:]):
        tools.rod((x+a,h,z),(x+b,k,z),.052,INK)
    tools.rod((x+.654,1.38,z),(x+.833,1.67,z),.089,STEEL)
    tools.rod((x+.833,1.67,z),(x+.68,1.801,z),.046,CREAM)
    tools.disc((x,2.725,z),.226,.116,INK)
    lamps.disc((x,2.82,z),.161,.12,GOLD,FLAT,18,.028)

def build():
    global floor, paint, shop, columns, roof, letters, lamps, tower, badge, tires, tools, neon, green, font
    if bpy.data.filepath:
        raise RuntimeError("Use a new scene to rebuild, or --export-only for an edited garage")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    font = bpy.data.fonts.load(str(SOURCE.with_name("FugazOne-Regular.ttf")))
    parts = [Part("Garage_"+n) for n in ("Floor", "Paint", "Booth", "Columns", "Canopy",
             "Letters", "Lamps", "Tower", "Wrench", "Tires", "Equipment", "Amber", "Garden")]
    floor, paint, shop, columns, roof, letters, lamps, tower, badge, tires, tools, neon, green = parts
    forecourt()
    posts()
    canopy()
    pylon()
    office()
    workshop()
    flowers()
    collection = bpy.data.collections.new("CodePark Garage")
    bpy.context.scene.collection.children.link(collection)
    for part in parts:
        if part is floor:
            part.create(collection, image_path=FLOOR, uv_at=lambda x,y,z: (x/5, y/5))
        else:
            part.create(collection, emission=.55 if part in (letters, lamps, neon) else 0)
    bpy.context.scene.unit_settings.system = 'METRIC'
    for area in bpy.context.screen.areas:
        if area.type != "VIEW_3D":
            continue
        space = area.spaces.active
        space.overlay.show_overlays = False
        space.shading.type = 'MATERIAL'
        space.shading.studiolight_background_alpha = .2
        space.shading.light = 'STUDIO'
        space.shading.show_cavity = True
        space.shading.cavity_type = 'BOTH'
        space.shading.background_type = 'VIEWPORT'
        space.shading.background_color = (.055,.086,.11)
        view = space.region_3d
        view.view_location = (0,.2,3.21)
        view.view_rotation = Vector((-9,18,-5.6)).to_track_quat('-Z','Y')
        view.view_distance = 27
        view.view_perspective = 'PERSP'
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE),compress=True)


if __name__ == "__main__":
    if "--export-only" not in sys.argv:
        build()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.data.collections["CodePark Garage"].objects:
        obj.select_set(True)
    result = bpy.ops.export_scene.gltf(
        filepath=str(GLB), export_format='GLB', use_selection=True,
        export_yup=True, export_animations=False, export_materials='NONE',
        export_texcoords=True, export_vertex_color='ACTIVE', export_extras=True)
    if "FINISHED" not in result:
        raise RuntimeError("Garage export failed")
