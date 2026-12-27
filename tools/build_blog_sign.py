"""Blender source for the roadside display of 灯的拾石记. Dimensions are metres."""
from math import cos, pi, sin
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_parts import garden_details, Part, FRONT, FLAT, X, Y, Z, rgb

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "resources/sign/codepark-stations.blend"
GLB = ROOT / "assets/environment/codepark-blog.glb"
WOOD = GLB.with_name("wood_table_diff_1k.jpg")
SITE = "灯的拾石记"
DOMAIN = "zengqing.icu"
SCREEN_Y = 3.17
INK, OAK = "533225", "ffedca"
CLAY, CREAM = "c34d32", "ffe5ad"


def frame(shell, wood, roof, lights):
    rng = Random(527)
    # Plastered gable and deep wooden lintel behind the hanging sign.
    shell.solid((0,5.29,0),lambda _: [(-3.52,0),(3.52,0),(3.52,.48),(0,1.94),(-3.52,.48)],
                .39, CREAM)
    wood.box(0,3.17,-.02,6.89,4.46,.44,OAK,.054)
    shell.panel((0,3.17,.242),6.55,4.15,.129,INK,.06,bevel=.012)
    for j in range(7):
        wood.box(0,1.296+j*.638,-.24,6.68,.62,.119,"f7cf98",.02)
    for h in (1.01,5.32):
        wood.box(0,h,.03,7.14,.24,.617,OAK,.03)
    for s in (-1,1):
        x = s*3.442
        wood.box(x,3.07,0,.426,5.8,.566,OAK,.039)
        for j in range(3):
            shell.box(x,.144+j*.251,0,.661-j*.044,.263,.743,
                      ("978c70","d2b686","e7c394")[j],.043)
        for y in (1.01,5.32):
            shell.disc((x,y,.376),.058,.067,INK,FRONT,8)
        for j in (1,2,3):
            h = 1.73-j*.409
            wood.box(s*j,5.4+h/2,0,.126,h,.463,OAK,.01)
        # Overlapping rows of fired tiles with staggered ends and raised lips.
        down = Vector((s,-.414,0)).normalized()
        up = Vector((.414*s,1,0)).normalized()
        axes = (down,-Z*s)
        origin = Vector((0,7.225,0))
        roof.panel(origin+down*2.03,4.14,1.648,.156,INK,.035,axes,.028)
        for z in (-.775,.775):
            roof.panel(origin+down*2.019+Z*z-up*.114,4.18,.182,.175,
                       "a65b30",.034,axes,.019)
        for i in range(11):
            for j in range(5):
                p = origin+down*(.211+i*.366+rng.uniform(-.025,.025))+Z*((j-2)*.364)
                p += up*(.154-.004*i+rng.uniform(-.012,.012))
                c = rng.choice(("be4726","e46632","cf532a","fa8b43","ad4229","da6236"))
                roof.panel(p,.47,.36,.104,c,0,axes,.014)
                roof.panel(p+down*.19+up*.039,.074,.325,.066,c,0,axes)
    for j in range(6):
        roof.disc((0,7.386,(j-2.5)*.313),.168,.333,"db6332",FRONT,10,.017)
    wood.box(0,6.31,0,.167,1.823,.525,OAK,.014)
    # Sill, window boxes and a letter slot.
    wood.box(0,.849,.066,7.08,.323,.79,OAK,.032)
    for x in (-2.39,2.39):
        shell.box(x,.544,.47,1.49,.51,.493,"bb5730",.052)
        shell.box(x,.77,.47,1.58,.109,.55,"ee9553",.019)
    x = 3.57
    shell.panel((x,1.832,.47),.646,.882,.348,"c92c20",.099,bevel=.029)
    shell.panel((x,2.244,.492),.737,.126,.483,"fa4931",.056)
    shell.box(x,2.061,.649,.455,.069,.037,"521f21",.015)
    shell.box(x,1.768,.673,.327,.206,.018,CREAM)
    for s in (-1,1):
        shell.rod((x+s*.159,1.864,.69),(x,1.743,.69),.012,CLAY,6)


def lettering(shell, label, light):
    for s in (-1,1):
        shell.rod((s*1.65,6.26,.532),(s*1.65,6.476,.532),.031,INK)
        shell.disc((s*1.94,5.921,.591),.051,.055,"af682f",FRONT,8)
    shell.panel((0,5.932,.39),4.42,1.021,.186,"87401c",.206,bevel=.028)
    label.panel((0,5.932,.495),4.29,.905,.117,"ffe4a0",.177,bevel=.022)
    shell.panel((0,.778,.49),3.05,.49,.137,"87452a",.073,bevel=.018)
    # One old carriage lamp, held by a projecting iron arm.
    x = 2.659
    shell.rod((x,5.897,.183),(x,5.897,.744),.029,INK)
    shell.rod((x,5.877,.723),(x,5.778,.723),.027,INK)
    for y,r,h,c in [(5.197,.232,.082,INK),(5.765,.272,.085,INK),
                    (5.836,.172,.079,"995530"),(5.123,.072,.104,INK)]:
        shell.disc((x,y,.723),r,h,c,FLAT,8,.011)
    light.disc((x,5.481,.723),.191,.505,"ffca54",FLAT,8,.039)
    for k in range(4):
        a = (k+.5)*pi/2
        p = Vector((x+.193*cos(a),5.481,.723+.193*sin(a)))
        shell.rod(p-Y*.26,p+Y*.26,.018,INK,6)


def vines(plants):
    rng = Random(137)
    leaf,flower = garden_details(plants,rng)
    for s,count in ((-1,8),(1,4)):
        for i in range(count):
            x = s*(3.69-i*.124)
            p = Vector((x,7.39-abs(x)*.414,.92))
            n = (21-i*6 if i<3 else rng.randint(4,8)) if s<0 else (10-i*2)
            for j in range(n):
                q=p+Vector((.052*sin(j+i),-.116,-.055 if j<6 else 0))
                plants.rod(p,q,.018,"557029",5)
                leaf(p,Vector(((-1)**j*.92,-rng.uniform(.4,1.4),.34)),rng.uniform(.18,.339))
                if rng.random()<.114:
                    flower(p+Z*.129)
                p=q
    for s in (-1,1):
        for i in range(25):
            p=Vector((s*rng.uniform(1.7,3.056),.756,rng.uniform(.37,.68)))
            leaf(p,Vector((rng.uniform(-.65,.65),1,.13)),rng.uniform(.21,.438))
            if i%3==0:
                flower(p+Y*rng.uniform(.18,.407)+Z*.158)


def garden(stone, plants):
    rng = Random(1126)

    def pebble(x,y,z,rx,h,rz,c):
        phase = rng.random()*pi
        prev = None
        for i,(s,t) in enumerate(((.83,0),(1,.38),(.76,.812),(.45,1))):
            col = rgb(c)
            col = tuple(v*(.62+.12*i) for v in col[:3])+(1,)
            ring = []
            for j in range(8):
                a = j*pi/4+phase
                k = s*rng.uniform(.92,1.08)
                p = Vector((x+rx*k*cos(a),y+t*h,z-rz*k*sin(a)))
                ring.append(stone.point(p,col))
            if prev:
                for j in range(8):
                    stone.faces.extend(((prev[j-1],prev[j],ring[j]), (prev[j-1],ring[j],ring[j-1])))
            else:
                stone.faces.append(tuple(reversed(ring)))
            prev = ring
        stone.faces.append(tuple(ring))

    # A small, offset stack of collected stones and a low planting trough.
    stone.panel((0,.112,0),6.87,.81,.28,"536260",.128,FLAT,.031)
    stone.panel((0,.254,0),6.74,.741,.067,INK,.10,FLAT)
    for s in (-1,1):
        for j,(dx,y,w,h) in enumerate(((0,-.03,.382,.277),(.015,.23,.29,.193),(-.021,.414,.205,.134))):
            pebble((3.046+dx)*s,y,.495,w,h,w*.746,("819193","cebda5","a4aba4")[j])
    for i in range(20):
        x = -2.88 + i*.298
        r = rng.uniform(.109,.218)
        pebble(x,.084,.399,r,r*1.11,r*.792,rng.choice(("999284","94a5ac","c5b69c","6e858a")))
    for i in range(37):
        x = rng.uniform(-2.746,2.746)
        p = Vector((x,.196,rng.uniform(.11,.50)))
        for j in range(6):
            a = rng.uniform(0,2*pi)
            u = Vector((sin(a),0,cos(a)))
            side = Y.cross(u)
            target = p + u*rng.uniform(.086,.215) + Y*rng.uniform(.143,.433)
            q = p.lerp(target,.54) + .049*Y
            root = plants.point(p,rgb("224642"))
            tip = plants.point(target,rgb(rng.choice(("9dcb4a","9bce6e","6cbe73","e3dc76"))))
            mid = plants.point(q,rgb("70af49"))
            for s in (1,-1):
                outer = plants.point(q+side*.047*s-.021*Y,rgb("3a8a4e"))
                plants.faces.extend(((root,outer,mid),(mid,outer,tip)))
        if i%3==0:
            q = p+Y*rng.uniform(.32,.443)+Z*.154
            plants.rod(p,q,.009,"619e40",5)
            for k in range(5):
                d = (cos(k*2*pi/5)*X+sin(k*2*pi/5)*Y)*.047
                plants.disc(q+d,.034,.018,CREAM if i%2 else "ffb126",FRONT,6)
            plants.disc(q+.018*Z,.029,.022,"ff932d",FRONT,8)


def station_titles(collection, screen):
    """Linked copies in Blender, one shared structure and three lettering sets in GLB."""
    brush = bpy.data.fonts.load(str(SOURCE.with_name("MaShanZheng-title.ttf")))
    projects = bpy.data.fonts.load(str(SOURCE.with_name("MaShanZheng-projects.ttf")))
    latin = bpy.data.fonts.load(str(ROOT/"resources/garage/FugazOne-Regular.ttf"))
    preview = bpy.data.collections.new("Station previews")
    bpy.context.scene.collection.children.link(preview)
    structure = list(collection.objects)
    for i,(title,caption,poster) in enumerate([
            (SITE,DOMAIN,None),("Vue 进阶项目","STATION 02","valley"),("更多创意探索","STATION 03","balloon")]):
        offset = i*8.65
        if poster:
            for source in structure:
                if source.name == "Blog_Screen":
                    copy = screen.create(preview, image_path=SOURCE.with_name(poster+".png"),
                                         uv_at=screen_uv, emission=.68)
                else:
                    copy = source.copy()
                    preview.objects.link(copy)
                copy.location.x = offset
        words = Part("Blog_Name"+str(i))
        if i == 1:
            words.text("Vue",(-1.202,5.95,.567),1.082,.48,.045,"285e49",font=latin)
            words.text("进阶项目",(.567,5.945,.567),2.204,.582,.045,"532b1b",font=projects)
        else:
            words.text(title,(0,5.945,.567),3.423,.681 if not i else .591,.045,"532b1b",
                       font=brush if not i else projects)
        obj = words.create(collection)
        obj["stationTitle"] = title
        obj.location.x = offset
        foot = Part("Blog_Caption"+str(i))
        foot.text(caption,(0,.8,.57),2.416,.261,.037,"fff4cb",font=latin)
        foot.create(collection,emission=.32).location.x = offset


def screen_uv(x,y,z):
    return .5+x/6.4, .5+(z-SCREEN_Y)/4


def build():
    if bpy.data.filepath:
        raise RuntimeError("Use a fresh scene to generate the display")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    collection = bpy.data.collections.new("CodePark Blog")
    bpy.context.scene.collection.children.link(collection)
    parts = [Part("Blog_"+n) for n in ("Cabinet","Timber","Roof","Title","Lantern","Stones","Garden","Screen")]
    shell, wood, roof, label, light, stone, plants, screen = parts
    frame(shell, wood, roof, light)
    lettering(shell, label, light)
    garden(stone, plants)
    vines(plants)
    # One uninterrupted 16:10 quad. The game loads the live preview from projects.js.
    screen.faces.append(tuple(screen.point(Vector((x,SCREEN_Y+h,.313)),rgb("ffffff"))
                              for x,h in ((-3.2,-2),(3.2,-2),(3.2,2),(-3.2,2))))
    for part in parts:
        if part is screen:
            obj = part.create(collection, image_path=ROOT/"assets/blog-preview.png",
                              uv_at=screen_uv, emission=.68)
            obj["title"] = SITE
            obj["domain"] = DOMAIN
        elif part is wood:
            part.create(collection, image_path=WOOD,
                        uv_at=lambda x,y,z: (z/4,(x+y)/4.5) if abs(x)>3.26 else (x/4,z/4))
        else:
            part.create(collection, emission=1.65 if part is light else .32 if part is label else 0)
    station_titles(collection, screen)
    bpy.context.scene.unit_settings.system = 'METRIC'
    for area in bpy.context.screen.areas:
        if area.type != "VIEW_3D":
            continue
        space = area.spaces.active
        space.overlay.show_overlays = False
        space.shading.type = 'MATERIAL'
        space.shading.studiolight_background_alpha = .25
        space.shading.studiolight_background_blur = .87
        space.shading.studiolight_rotate_z = .6
        view = space.region_3d
        view.view_location = (8.65,0,3.57)
        view.view_rotation = Vector((0,14,-1.34)).to_track_quat('-Z','Y')
        view.view_distance = 37
        view.view_perspective = 'PERSP'
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE),compress=True)


if __name__ == "__main__":
    if "--export-only" not in sys.argv:
        build()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.data.collections["CodePark Blog"].objects:
        if obj.name.startswith(("Blog_Name","Blog_Caption")):
            obj.location.x = 0
        obj.select_set(True)
    result = bpy.ops.export_scene.gltf(
        filepath=str(GLB), export_format='GLB', use_selection=True,
        export_yup=True, export_animations=False, export_materials='NONE',
        export_texcoords=True, export_vertex_color='ACTIVE', export_extras=True)
    if "FINISHED" not in result:
        raise RuntimeError("Display export failed")
