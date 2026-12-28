"""blender -b --factory-startup -P tools/build_hamlet.py
Re-export edits with blender -b resources/decor/hamlet.blend -P tools/build_hamlet.py -- --export-only
Model in web coordinates. +Z faces the street, origin at the lot centre.
"""
from pathlib import Path
from math import pi, sin, cos, ceil
import sys
import bpy
from mathutils import Vector
sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_parts import Part, rgb, X, Y, Z, FRONT, FLAT
from build_decor import patch, rings

ROOT = Path(__file__).resolve().parents[1]
OAK, DARK, HONEY, CREAM = '78422e','442636','ad633c','ffedc3'
GOLD, COPPER, JADE = 'ffbc4e','285459','458576'
CLAY = ('bf472e','db5b32','bc4632','e76f40','d35431','af4235')
SLATE = ('315364','48777c','356979','5a8680','366477')
WINE = ('823535','a84131','954038','c45538','9e4033')


class House(Part):
    def __init__(self, name, distant):
        super().__init__(name+('Far' if distant else ''))
        self.distant = distant


def face(p, points, color, wash=None):
    ids = []
    for i,pt in enumerate(points):
        r,g,b,a = rgb(color)
        k = wash[i] if wash else 1
        ids.append(p.point(pt,(r*k,g*k,b*k,a)))
    p.faces.append(tuple(ids))


def beam(p,a,b,width,depth,color,u=X):
    v = (b-a).normalized()
    p.panel((a+b)/2,(b-a).length,width,depth,color,plane=(v,u.cross(Y).cross(v)))


def roof(p,origin,span,length,rise,offset,palette,u=X):
    """Swept eaves. Overlapping staggered tiles are open shells over a dark deck."""
    n = u.cross(Y)
    peak = origin+offset*u+rise*Y
    small = span<2
    for s in [-1,1]:
        run = span-s*offset
        def slope(t):
            return peak+u*s*run*t-Y*rise*(t+.28*t*(1-t))
        rows = ceil((run**2+rise**2)**.5/.36)
        if p.distant:
            rows = 3
        cols = ceil(2*length/.395)
        w = length*2/cols
        for j in range(rows):
            a,b = slope(j/rows),slope((j+1)/rows)
            v = (b-a).normalized()
            axis = -s*n
            up = v.cross(axis)
            if p.distant:
                p.panel((a+b)/2-up*.03,(a-b).length+.04,2*length,.18,palette[1],plane=(v,axis))
                continue
            p.panel((a+b)/2-up*.072,(a-b).length+.03,2*length,.14,DARK,plane=(v,axis))
            for i in range(cols+j%2):
                left = max(0,i-.5*(j%2))
                right = min(cols,i+1-.5*(j%2))
                l,r = left*w-length,right*w-length
                k = i*31+j*13+s*7
                lip = b+v*(.051+.025*sin(k*1.63))+up*(.052+.013*sin(k))
                start = a+up*.008
                face(p,[start+axis*l,lip+axis*l,
                        lip+axis*(l+.22*(r-l))+v*.042,
                        lip+axis*(r-.15*(r-l))+v*.037,
                        lip+axis*r,start+axis*r],palette[(k+i*j)%len(palette)],
                     [.52,.84,1.05,1.15,.88,.55])
        if p.distant: continue
        for side in [-1,1]:
            for j in range(4):
                a,b = [slope(t/4)+n*side*length for t in (j,j+1)]
                beam(p,a,b,.18 if small else .25,.115,HONEY,u)
                beam(p,a-Y*.09,b-Y*.09,.075,.13,OAK,u)
        p.rod(slope(1)-n*length,slope(1)+n*length,.085,OAK,7)
    p.rod(peak-n*(length+.15),peak+n*(length+.15),.135,palette[1],9)


def masonry(p,width,depth,rows):
    p.box(0,.16*rows-.19,0,2*width,.32*rows+.38,2*depth,'806356')
    if getattr(p,'distant',False): return
    for u,r,d in [(X,width,depth),(-X,width,depth),(Z,depth,width),(-Z,depth,width)]:
        for j in range(rows):
            a = -r
            i = 0
            while a<r-.01:
                k = i*7+j*31
                b = min(r,a+(.42 if j%2 and not i else .83+.18*sin(k)))
                if r-b<.23: b=r
                c = u.cross(Y)*(d+.01)+Y*(j*.32)
                face(p,[c+u*x+Y*y for x,y in [(a+.012,.06),(a+.09,.014),(b-.05,.02),
                    (b-.012,.25),(b-.08,.306),(a+.04,.294)]],
                    ('bc9577','967a6c','daad82','bda087','a8846f')[k%5],[.67,.69,.8,.98,1,.95])
                a=b
                i+=1


def arch(w,h,r):
    return [(-w/2,0),(w/2,0)]+[(cos(i*pi/10)*w/2,h-r+r*sin(i*pi/10)) for i in range(11)]


def opening(p,g,c,u,w,h,paint,shutters=False,door=False,lit=True):
    n = u.cross(Y)
    plane = (u,Y)
    if getattr(p,'distant',False):
        patch(p,c+Y*h*.5+n*.08,u,Y,w+.16,h+.08,paint if door else OAK)
        if shutters:
            for s in [-1,1]:
                patch(p,c+u*s*(w/2+.36)+Y*h*.48+n*.07,u,Y,.44,h*.91,paint)
        return
    def layer(part,pts,z,color):
        face(part,[c+u*x+Y*y+n*z for x,y in pts],color)
    p.solid(c,lambda _:arch(w+.24,h+.14,.37),.16,DARK,plane)
    layer(p,arch(w+.14,h+.085,.34),.086,HONEY)
    layer(p,arch(w,h,.32),.095,paint if door else DARK)
    low = .07
    if door:
        for j in range(6):
            patch(p,c+u*(j-2.5)*w/6+Y*.71+n*.103,u,Y,.018,1.42,DARK)
        p.disc(c+u*.41+Y*.98+n*.14,.073,.09,GOLD,plane,10)
        p.panel(c-Y*.07+n*.13,w+.53,.24,.54,'b99170',plane=plane,bevel=.04)
        low = 1.39
    pane = arch(w-.12,h-.07-low,.29)
    face(g,[c+u*x+Y*(y+low)+n*.11 for x,y in pane],
         'ffdf92' if lit else '705358',[1,1]+[.46+.12*cos(i*pi/5) for i in range(11)])
    for j in range(1,ceil(w/.62)):
        patch(p,c+u*w*(j/ceil(w/.62)-.5)+Y*((h+low)/2-.05)+n*.125,u,Y,.052,h-low-.11,OAK)
    for y in ([low,h-.36] if door else [h*.42,h-.36]):
        patch(p,c+Y*y+n*.127,u,Y,w,.055,OAK)
    if door: return
    p.panel(c+n*.067,w+.43,.13,.36,CREAM,plane=plane)
    if shutters:
        for s in [-1,1]:
            mid = c+u*s*(w/2+.36)+Y*(h*.48)
            p.panel(mid,.44,h*.91,.13,paint,plane=plane)
            for j in range(6):
                patch(p,mid+n*.072+Y*(j-2.5)*h*.13,u,Y,.37,.026,DARK)
            for j in [-1,1]:
                patch(p,mid+n*.078+Y*j*h*.37,u,Y,.46,.06,OAK)


def geraniums(p,c,width):
    """A tapered window box with overlapping painted leaves and flower heads."""
    a = width/2
    p.solid(c,lambda _:[(-a+.06,-.25),(a-.06,-.25),(a,0),(-a,0)],.34,OAK)
    p.box(*c,width+.06,.066,.39,HONEY)
    for i in range(ceil(width*9)):
        stem = c+X*(i*.11-a+.06)+Z*(.08+.055*sin(i*3))
        for s in [-1,1]:
            v = X*s*.125+Y*(.14+.1*sin(i*4+s))+Z*.095
            side = Vector((v.y,-v.x,0)).normalized()*.072
            face(p,[stem,stem+v*.58+side,stem+v,stem+v*.57-side],
                 ('699438','427044','94a938')[i%3],[.48,.83,1,.75])
        if i%3==1: continue
        center = stem+Y*(.24+.065*sin(i*4))+Z*.11
        face(p,[center+(X*cos(t*pi/5)+Y*sin(t*pi/5))*(.061 if t%2 else .103)
                for t in range(10)],('f45039','ffab82','fff2cc','e63638')[i%4])
        patch(p,center+Z*.008,X,Y,.047,.047,GOLD)


def bakery(p,g):
    opening(p,g,Vector((-2,.19,3.08)),X,1.33,2.42,JADE,door=True)
    opening(p,g,Vector((1,.69,3.08)),X,3.32,1.82,JADE)
    for x in [-3,-1.05,3]:
        p.box(x,1.53,3.14,.19,2.93,.26,COPPER)
    # Loaves with scored crusts on the shop sill.
    p.box(1,.84,3.28,3.49,.12,.34,OAK)
    for i in range(0 if p.distant else 5):
        c = Vector((-.32+i*.65,.9,3.29))
        p.solid(c,lambda _:arch(.59,.24,.22),.22,'dc8436')
        for j in [-1,0,1]:
            a = c+X*j*.13+Z*.12+Y*.115
            beam(p,a,a+X*.066+Y*.09,.033,.02,CREAM)
    # Canvas under tension, with a curved drop at each seam.
    for i in range(11):
        c = Vector(((i-5)*.53,2.94,3.14))
        col = CREAM if i%2 else JADE
        for j in range(4):
            a,b = [c+Z*t*1.21-Y*(.63*t-.23*t*t) for t in (j/4,(j+1)/4)]
            strip = [a-X*.265,b-X*.265,b+X*.265,a+X*.265]
            face(p,strip,col,[.72,.98,.98,.72])
            face(p,strip[::-1],col,[.62]*4)
        if p.distant: continue
        p.solid(b,lambda _:[(-.265,0),(-.265,-.13),(-.18,-.22),(0,-.26),
                            (.18,-.22),(.265,-.13),(.265,0)],.048,col)
    if p.distant: return
    for s in [-1,1]:
        geraniums(p,Vector((1.97*s,3.86,3.36)),1.36)
    p.panel((0,3.27,3.21),4.4,.69,.19,OAK,.18)
    p.panel((0,3.27,3.32),4.25,.56,.06,COPPER,.14)
    p.text('BAKERY',(0,3.28,3.37),2.69,.36,.03,CREAM,font=bpy.data.fonts[0])
    for s in [-1,1]:
        p.disc((s*1.76,3.28,3.37),.108,.04,GOLD,FRONT,8)


def inn(p,g,h):
    opening(p,g,Vector((0,.18,3.08)),X,1.48,2.48,'804331',door=True)
    for s in [-1,1]:
        opening(p,g,Vector((s*2.18,.84,3.08)),X,1.51,1.59,COPPER)
        for x in [1.02,3.21]:
            c = Vector((s*x,0,3.31))
            p.box(*(c+Y*1.56),.19,3.12,.22,OAK)
            beam(p,c+Y*2.18,c+Y*2.94+X*s*(.72 if x<2 else -.72),.14,.16,HONEY)
        # Twin projecting dormers, bedded into the main roof.
        c = Vector((s*1.89,h+.16,2.77))
        p.solid(c-Z*1.13,lambda _:[(-.83,0),(.83,0),(.83,1.15),(0,1.94),(-.83,1.15)],2.26,CREAM)
        roof(p,c+Y*1.1-Z*1.02,1.09,1.34,1.09,0,WINE)
        opening(p,g,c+Y*.15,X,.78,1.04,COPPER,lit=s>0)
    p.box(0,3.03,3.59,7.14,.24,1.32,OAK)
    for y in [3.24,4.07]:
        p.box(0,y,4.18,7.09,.115,.14,HONEY)
        for s in [-1,1]:
            p.box(3.45*s,y,3.59,.12,.11,1.18,HONEY)
    if p.distant: return
    for s in [-1,1]:
        geraniums(p,Vector((2.15*s,3.58,4.34)),1.94)
    for i in range(23):
        x = (i-11)*.314
        p.solid((x,3.65,4.18),lambda _:[(-.08,-.41),(.08,-.41),(.042,-.15),
                 (.1,0),(.043,.18),(.09,.41),(-.09,.41),(-.043,.18),(-.1,0),(-.042,-.15)],.078,OAK)
    p.panel((0,3.13,4.29),1.63,.58,.14,'283e4c',.15)
    p.text('INN',(0,3.13,4.38),.94,.31,.02,GOLD,font=bpy.data.fonts[0])


def cottage(p,g):
    opening(p,g,Vector((1.18,.18,3.08)),X,1.19,2.28,'953d34',door=True)
    opening(p,g,Vector((-1.59,.86,3.08)),X,1.42,1.56,'b64834',True)
    if not p.distant:
        geraniums(p,Vector((-1.59,.86,3.38)),1.65)
    roof(p,Vector((1.18,2.49,3.48)),1.27,.74,1.02,-.11,SLATE)
    for s in [-1,1]:
        x = 1.18+s*.94
        p.box(x,1.34,3.34,.14,2.68,.16,OAK)
        beam(p,Vector((x,1.93,3.35)),Vector((x,2.63,4.11)),.13,.13,HONEY,Z)


def home(name,wall,palette,paint,h,rise,offset,distant=False):
    p,g = House(name,distant),Part(name+'Light')
    long = name=='Inn'
    low = name=='Lodge'
    u = -Z if long else X
    n = u.cross(Y)
    r,d = (3,3.5) if long else (3.5,3)
    p.box(0,h/2-.06,0,7,h-.12,6,wall)
    masonry(p,3.54,3.045,2)
    # Follow the concave roof deck, particularly over the long cottage slope.
    def gable(_):
        pts = [(-r,-.22),(r,-.22)]
        for side,steps in [(1,range(6,-1,-1)),(-1,range(1,7))]:
            run = r-side*offset
            for j in steps:
                t = j/6*run/(run+.57)
                y = rise+.05-(rise+.39)*(t+.28*t*(1-t))
                pts.append((offset+side*run*j/6,y))
        return pts
    p.solid(Y*h,gable,2*d,wall,(u,Y))
    roof(p,Y*(h-.24),r+.57,d+.59,rise+.39,offset,palette,u)
    for s in [-1,1]:
        for z in [-3,3]:
            p.box(s*3.445,h/2+.24,z,.18,h-.48,.19,OAK)
        # The upper gable and its king post.
        c = n*s*(d+.045)+Y*h
        for t in [-1,1]:
            beam(p,c+u*t*(r-.13),c+u*offset+Y*(rise-.22),.15,.13,OAK,u)
            end = offset+t*(r-t*offset)*.54
            beam(p,c+u*(offset+t*.72)-Y*.095,c+u*end+Y*(rise-.22)*.46,.13,.125,HONEY,u)
        p.panel(c+u*offset+Y*(rise*.44),.15,rise*.9,.13,OAK,plane=(u,Y))
        opening(p,g,c+u*offset+Y*.32+n*s*.092,s*u,.91,1.36,paint,lit=s>0)
        if distant: continue
        for i in range(9):
            a = u*s*r+n*((i-4)*d*.235)+Y*(h-.29)
            beam(p,a-Y*.4,a+u*s*.41+Y*.04,.113,.128,OAK,u)
    for y in [.64,h]+([] if low else [3.05]):
        p.box(0,y-(.09 if y==h else 0),0,7.22,.18,6.21,OAK)
    for axis,distance in [(X,3),(-X,3),(Z,3.5),(-Z,3.5)]:
        for level in range(1 if low else 2):
            if axis==X and not level: continue
            for s in [-1,1]:
                c = axis.cross(Y)*(distance+.062)+axis*s*(1.52 if distance>3 else 1.97)
                y = (.94 if not level else (3.84 if name=='Bakery' else 3.58))
                opening(p,g,c+Y*y,axis,1.12,1.49,paint,True,lit=s>0 or axis==X or not level)
            if not low and level and not distant:
                c = axis.cross(Y)*(distance+.06)+Y*3.14
                for s in [-1,1]:
                    beam(p,c+axis*s*.81,c+axis*s*.81+Y*(h-3.17),.125,.135,OAK,axis)
                    beam(p,c+axis*s*.78+Y*(h-4.14),c+Y*(h-3.17),.11,.11,HONEY,axis)
    if long: inn(p,g,h)
    elif low: cottage(p,g)
    else: bakery(p,g)
    # Stepped flue with a pair of terracotta pots.
    c = Vector((2.35 if long else 1.87,h+rise+.39,-1.06))
    p.box(*(c-Y*1.64),.87,3.28,.76,'b65a42')
    if distant: return (p,)
    for j in range(8):
        patch(p,c-Y*(.34+j*.24)+Z*.383+X*(.18*sin(j*4)),X,Y,.35,.16,'e68b61')
    for y,w,col in [(-.33,.98,OAK),(-.16,1.06,'dd9969'),(0,1.14,DARK)]:
        p.box(*(c+Y*y),w,.15,w-.11,col)
    for s in [-1,1]:
        q = c+X*.245*s
        p.disc(q+Y*.26,.172,.48,'a64a32',FLAT,9)
        p.disc(q+Y*.49,.21,.134,'df7952',FLAT,9)
        p.disc(q+Y*.56,.147,.016,DARK,FLAT,9)
    return p,g


def clock():
    p,g = Part('Belfry'),Part('BelfryLight')
    masonry(p,2.23,2.23,5)
    p.box(0,5.82,0,4.28,9.78,4.28,'f8d39a')
    for h,w,t,col in [(1.65,4.55,.21,'daa97c'),(6.43,4.5,.22,HONEY),
                       (6.64,4.75,.2,CREAM),(10.38,4.66,.21,OAK),
                       (10.62,5,.26,'d89c64'),(13.47,5.12,.26,OAK)]:
        p.box(0,h,0,w,t,w,col)
    for n in [X,Z,-X,-Z]:
        u = Y.cross(n)
        plane = (u,Y)
        c = n*2.17
        for j in range(10):
            p.panel(c+u*1.94+Y*(1.94+j*.47),.56 if j%2 else .38,.43,.15,
                    ('b68660','e2b886','d79d71')[j%3],plane=plane)
        opening(p,g,c+Y*.18,u,1.48,2.91,COPPER,door=True)
        for s in [-1,1]:
            opening(p,g,c+Y*3.91+u*s*.49,u,.54,1.85,COPPER)
            p.panel(c+Y*8.55+u*s*1.94,.23,3.77,.26,OAK,plane=plane)
        center = c+Y*8.55
        for r,z,col in [(1.73,.01,OAK),(1.61,.103,GOLD),(1.54,.16,COPPER)]:
            p.disc(center+n*z,r,.13,col,plane,40)
        g.disc(center+n*.24,1.36,.05,CREAM,plane,48)
        for j in range(60):
            a = j*pi/30
            radial = sin(a)*u+cos(a)*Y
            tangent = cos(a)*u-sin(a)*Y
            major = j%5==0
            patch(p,center+n*.28+radial*(1.12 if major else 1.27),
                  tangent,radial,.104 if major else .038,.32 if major else .078,DARK)
            if major:
                p.disc(center+radial*1.465+n*.235,.049,.03,GOLD,plane,6)
        for a,r in [(-1.04,.84),(1.04,1.17)]:
            v = sin(a)*u+cos(a)*Y
            w = cos(a)*u-sin(a)*Y
            face(p,[center+n*.31+v*y+w*x for x,y in [(0,-.26),(.063,0),(.103,r*.69),(0,r),(-.103,r*.69),(-.063,0)]],DARK)
        p.disc(center+n*.35,.12,.11,GOLD,plane,12)
        p.box(*(u*1.92+n*1.92+Y*12.1),.44,2.93,.44,OAK)
        # Open bell chamber with a carved arch and gilded inner reveal.
        for z,col,r in [(1.93,HONEY,1.69),(2.09,OAK,1.56)]:
            pts = [(r,2.64),(-r,2.64)]+[(-r*cos(j*pi/16),1.21+1.17*sin(j*pi/16)) for j in range(17)]
            p.solid(n*z+Y*10.76,lambda _:pts,.18,col,plane)
        for j in range(7):
            a = c+Y*10.29+u*(j-3)*.61
            beam(p,a-Y*.3,a+n*.31+Y*.17,.13,.16,HONEY,u)
    rings(p,[(11.31,1.03),(11.46,.98),(11.69,.75),(12.42,.58),(12.64,.42),(12.73,.14)],
          ['ad5c24','cd7c28','e59732'],20)
    p.disc(Y*11.29,1.06,.105,GOLD)
    p.disc(Y*11.12,.17,.29,OAK)
    p.rod(Y*12.6,Y*13.6,.12,DARK)
    # Flared copper skirt, onion lantern, needle and swallowtail.
    p.box(0,13.54,0,5.61,.12,5.61,COPPER)
    rings(p,[(13.49,3.96),(13.72,3.99),(14.16,2.78),(14.82,1.94),(15.13,1.78)],
          [COPPER,'43867d','38786e','396870'],4)
    rings(p,[(15.12,1.28),(15.26,1.32),(15.38,.91),(15.82,1.08),(16.22,1.03),
             (16.72,.78),(17.34,.4),(18.37,.068)],['387771','539688','326368','4a8a7d'],16)
    for h,r in [(15.2,1.35),(15.51,1.02),(18.27,.2)]:
        p.disc(Y*h,r,.11,GOLD,FLAT,16)
    p.rod(Y*18,Y*19.92,.048,OAK)
    p.disc(Y*19.87,.12,.19,GOLD,FLAT,10)
    p.solid(Y*19.26,lambda _:[(0,-.45),(.64,-.57),(1.95,-.26),(1.25,.03),
            (2.12,.56),(.67,.32),(0,.44)],.048,'db4127')
    return p,g


if '--export-only' not in sys.argv:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    # Create the built-in Bfont even when the factory scene has no text.
    text_data = bpy.data.curves.new('Lettering','FONT')
    specs = [('Bakery','ffe5b7',CLAY,JADE,5.93,3.04,-.31),
             ('Lodge','ffd396',SLATE,'ac4338',3.13,3.37,-.83),
             ('Inn','ffebca',WINE,'46678b',5.76,2.96,0)]
    buildings = [home(*spec)+home(*spec,distant=True) for spec in specs]+[clock()]
    bpy.data.curves.remove(text_data)
    for j,parts in enumerate(buildings):
        for p in parts:
            obj=p.create(bpy.context.scene.collection)
            obj.location.x=(j-1.5)*10
            if p.name.endswith('Far'):
                obj.location.y=12
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.shading.color_type='VERTEX'
            area.spaces.active.region_3d.view_distance=35
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'resources/decor/hamlet.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=str(ROOT/'assets/environment/hamlet.glb'),export_format='GLB',
    export_animations=False,export_materials='NONE',export_vertex_color='ACTIVE',export_normals=False)



