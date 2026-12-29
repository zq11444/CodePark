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
        rows = ceil((run**2+rise**2)**.5/.43)
        if p.distant:
            rows = 3
        cols = ceil(2*length/.43)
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
                # Column-anchored pigments read as long brushed strokes from the lane.
                tint = palette[(i//2+s%2+(j//5)*2)%len(palette)]
                shade = .9 if s<0 else 1
                face(p,[start+axis*l,lip+axis*l,
                        lip+axis*(l+.22*(r-l))+v*.042,
                        lip+axis*(r-.15*(r-l))+v*.037,
                        lip+axis*r,start+axis*r],tint,
                     [w*shade for w in (.48,.8,1.06,1.16,.88,.5)])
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
    for u,r,dist in [(X,width,depth),(-X,width,depth),(Z,depth,width),(-Z,depth,width)]:
        out = u.cross(Y)
        for j in range(rows):
            a = -r
            i = 0
            while a<r-.01:
                k = i*7+j*31
                b = min(r,a+(.42 if j%2 and not i else .83+.18*sin(k)))
                if r-b<.23: b=r
                c = out*(dist+.01)+Y*(j*.32)
                face(p,[c+u*x+Y*y for x,y in [(a+.012,.06),(a+.09,.014),(b-.05,.02),
                    (b-.012,.25),(b-.08,.306),(a+.04,.294)]],
                    ('bc9577','967a6c','daad82','bda087','a8846f')[k%5],[.67,.69,.8,.98,1,.95])
                if j<2 and i%4==1 and b-a>.5:
                    # Projecting staggered ashlar blocks sit on this face's own normal distance.
                    mid = (a+b)/2
                    bw,bd = (b-a-.08,.13) if abs(u.x)>.5 else (.13,b-a-.08)
                    cx = out*(dist+.04)+u*mid
                    p.box(cx.x,.16+j*.32,cx.z,bw,.25,bd,('b48e72','d8ae85','9d806f')[i%3])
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


def quad(p,pts,color,wash=None,hint=None):
    """Single winding-safe painted facet (or two-sided when hint is omitted)."""
    if hint is not None and (pts[1]-pts[0]).cross(pts[2]-pts[0]).dot(hint)<0:
        pts = pts[::-1]
    face(p,pts,color,wash)


def medallion_wheat(p,center,u,scale=1):
    """Gilded wheat sheaf on a deep teal roundel; every ear faces outward on both lots."""
    n = u.cross(Y)
    plane = (u,Y)
    p.disc(center+n*.035,.64*scale,.06,GOLD,plane,16)
    p.disc(center+n*.066,.535*scale,.024,'234448',plane,16)
    q = center+n*.084
    def gold(pts,col):
        quad(p,[q+u*x*scale+Y*y*scale for x,y in pts],col,None,n)
    patch(p,q-n*.003-Y*.02*scale,u,Y,.05*scale,.74*scale,'f6bd45')
    for j in range(5):
        y = -.26+j*.135
        for s in (-1,1):
            gold([(0,y),(s*.085,y+.035),(s*.245,y+.19),(s*.095,y+.155)],('ffd463','f0aa36')[j%2])
            # Fine awn bristle above each grain.
            gold([(s*.17,y+.14),(s*.28,y+.28),(s*.20,y+.15)],'ffe18a')
    gold([(0,.32),(-.075,.47),(0,.65),(.075,.47)],'ffe28c')
    for s in (-1,1):
        gold([(0,-.41),(s*.27,-.27),(s*.33,-.18),(s*.06,-.33)],'7aa348')


def round_window(p,g,center,u,r,lit=True):
    """Deep-set oculus with timber rings, glowing pane and cross mullions."""
    n = u.cross(Y)
    plane = (u,Y)
    p.disc(center+n*.035,r+.14,.16,DARK,plane,16)
    p.disc(center+n*.075,r+.065,.12,HONEY,plane,16)
    g.disc(center+n*.13,r,.04,'ffdf92' if lit else '6c5c68',plane,16)
    patch(p,center+n*.155,u,Y,.05,r*2,OAK)
    patch(p,center+n*.158,u,Y,r*2,.05,OAK)
    p.panel(center-Y*(r+.14)+n*.11,2*r+.38,.12,.25,CREAM,plane=plane)
    p.disc(center+n*.16,.085,.03,GOLD,plane,8)


def curved_rail(p,a,b,h,d,color):
    t = (b-a).normalized()
    p.panel((a+b)/2,(b-a).length+.025,h,d,color,plane=(t,Y))


def side_bay(p,g,s):
    """Curved bakery bay on side s*X: one continuous sill line, two-sided hood and awning."""
    u = Vector((0,0,-s))
    ts = (-1,-.6,-.2,.2,.6,1)
    pts = [Vector((s*3.47,0,0))+u*(t*1.14)+s*X*(.55*cos(t*pi/2)) for t in ts]
    for k in range(5):
        a,b = pts[k],pts[k+1]
        t0,t1 = ts[k],ts[k+1]
        sn = (b-a).normalized().cross(Y).normalized()
        # Glass sits just above the shared sill course; nothing hidden behind opaque panes.
        quad(g,[a+Y*1.0,b+Y*1.0,b+Y*2.38,a+Y*2.38],'ffdf92',[.95,.84,1.05,1.08],sn)
        curved_rail(p,a+Y*.93,b+Y*.93,.15,.24,'cbb69d')
        curved_rail(p,a+Y*2.41,b+Y*2.41,.13,.15,OAK)
        w0 = Vector((s*3.48,2.73,0))+u*(t0*1.14)
        w1 = Vector((s*3.48,2.73,0))+u*(t1*1.14)
        f0,f1 = a+Y*2.52,b+Y*2.52
        quad(p,[w0,w1,f1,f0],COPPER,None,sn+Y)
        quad(p,[w0,w1,f1,f0],COPPER,None,-(sn+Y))
        curved_rail(p,f0+sn*.03,f1+sn*.03,.11,.12,'5b9b8c')
    for pt in pts:
        p.box(pt.x,1.68,pt.z,.075,1.48,.075,OAK)
    # Straight sill links meet the flanking windows' cream sills (z = +/-1.625) without overlap.
    for e in (-1,1):
        p.panel(Vector((s*3.628,.94,e*1.38)),.49,.13,.34,CREAM,plane=(Z,Y))
    # Scalloped two-tone awning above the hood, clear of the upper windows; underside finished.
    up = Vector((s*.6,1,0))
    for i in range(7):
        zc = (i-3)*.41
        col = CREAM if i%2 else JADE
        for j in range(3):
            pa,pb = j/3,(j+1)/3
            c0 = Vector((s*(3.50+.62*pa),3.22-.48*pa+.10*pa*pa,zc))
            c1 = Vector((s*(3.50+.62*pb),3.22-.48*pb+.10*pb*pb,zc))
            quad(p,[c0-Z*.205,c0+Z*.205,c1+Z*.205,c1-Z*.205],col,None,up)
            quad(p,[c0-Z*.205,c0+Z*.205,c1+Z*.205,c1-Z*.205],col,None,-up)
        out = Vector((s*4.12,2.84,zc))
        contour = [(-.205,.03),(.205,.03),(.205,-.09),(.1,-.19),(0,-.23),(-.1,-.19),(-.205,-.09)]
        quad(p,[out+Z*x+Y*y for x,y in contour],col,None,X*s)


def lodge_porch(p,g):
    """Deep timber entry porch with a gabled slate roof, deck and rustic bench."""
    cx = 1.18
    p.box(cx,.16,3.56,2.64,.26,1.42,'6e4b37')
    for i in range(6):
        patch(p,Vector((cx+(i-2.5)*.42,.3,3.56)),X,-Z,.39,1.36,'a6744f')
    for sx in (-1,1):
        x = cx+sx*1.14
        for z in (3.2,4.12):
            p.box(x,1.43,z,.17,2.3,.17,OAK)
            p.box(x,.36,z,.25,.14,.25,'8e7a68')
            beam(p,Vector((x,2.06,z)),Vector((x-sx*.38,2.5,z)),.11,.12,HONEY,Z)
        # Side handrail and spindle balusters (open toward the door).
        p.box(x,1.02,3.66,.11,.1,.96,HONEY)
        for z in (3.42,3.66,3.9):
            p.box(x,.65,z,.065,.68,.065,OAK)
    p.box(cx,2.48,4.14,2.62,.22,.2,OAK)
    p.box(cx,2.48,3.2,2.62,.2,.18,OAK)
    # Open gable tympanum facing the street.
    quad(p,[Vector((cx-1.3,2.55,4.25)),Vector((cx+1.3,2.55,4.25)),Vector((cx,3.82,4.25))],CREAM,None,Z)
    roof(p,Vector((cx,2.5,3.53)),1.42,.78,1.3,0,SLATE)
    beam(p,Vector((cx,2.62,4.29)),Vector((cx,3.72,4.29)),.1,.1,OAK,X)
    p.disc(Vector((cx,2.98,4.31)),.16,.05,GOLD,FRONT,10)
    # Bench, log pile and a post-side lantern (doorway left clear); wick joins the light mesh.
    p.box(cx-.62,.55,3.42,1.05,.1,.36,HONEY)
    for dx in (-1.08,-.18):
        p.box(cx+dx,.4,3.42,.09,.3,.3,OAK)
    for row in range(2):
        for col in range(3-row):
            p.rod(Vector((cx+.58+col*.16+row*.08,.38+row*.14,3.32)),
                  Vector((cx+.58+col*.16+row*.08,.38+row*.14,3.64)),.07,'9a623d',6)
    lx,lz = cx-1.42,4.12
    p.box((cx-1.14+lx)/2,2.16,lz,.36,.05,.06,DARK)
    p.box(lx,2.11,lz,.04,.1,.04,DARK)
    p.box(lx,2.06,lz,.23,.05,.23,GOLD)
    p.box(lx,1.70,lz,.21,.05,.21,GOLD)
    for dx in (-.085,.085):
        for dz in (-.085,.085):
            p.box(lx+dx,1.88,lz+dz,.026,.32,.026,GOLD)
    g.box(lx,1.88,lz,.135,.32,.135,'ffdf92')


def inn_gallery(p,g):
    """Continuous wraparound timber gallery on cantilever brackets and a two-sided ale sign."""
    for s in (-1,1):
        p.box(s*3.82,3.03,-.055,.80,.24,5.96,OAK)
        # Corner principal posts tie side and front rails together with butt joints.
        for z in (-2.88,-.46,.46,2.88,4.12):
            p.box(s*4.12,4.425,z,.16,2.55,.16,OAK)
        for y in (3.24,4.07):
            p.box(s*4.12,y,.495,.12,.11,7.09,HONEY)
        for i in range(13):
            z = -2.94+i*.54
            p.box(s*4.12,3.65,z,.075,.76,.075,OAK if i%3 else HONEY)
        for z in (-2.88,-.46,.46,2.88):
            # Ground feet stay inside the wall/collider line; knee braces carry the outer deck.
            p.box(s*3.43,1.455,z,.17,2.91,.17,OAK)
            beam(p,Vector((s*3.44,2.02,z)),Vector((s*4.06,2.90,z)),.14,.14,HONEY,Z)
            beam(p,Vector((s*4.12,4.95,z)),Vector((s*3.62,4.42,z)),.1,.1,HONEY,Z)
        p.box(s*4.12,5.70,.53,.17,.14,7.02,HONEY)
        # Braced overhang under each front gallery corner.
        beam(p,Vector((s*3.21,2.12,3.35)),Vector((s*4.04,2.89,3.98)),.14,.14,HONEY,Z)
        beam(p,Vector((s*3.21,2.89,3.45)),Vector((s*4.04,2.89,4.04)),.15,.14,OAK,X)
    # Carved verge pendants and a sunburst boss above the gable window on both gables.
    for s in (-1,1):
        nn = X*s
        u = Y.cross(nn)
        plane = (u,Y)
        cx = s*3.62
        for t in (-1,1):
            a = Vector((cx,5.86,t*3.42))
            b = Vector((cx,8.68,0))
            for k in range(1,5):
                pt = a.lerp(b,k/5)-Y*.34+nn*.05
                r = .12
                quad(p,[pt+u*x+Y*y for x,y in [(0,-r*1.5),(r,0),(0,r*1.5),(-r,0)]],HONEY,None,nn)
        boss = Vector((cx+s*.03,8.24,0))
        p.disc(boss,.32,.06,GOLD,plane,12)
        p.disc(boss+nn*.04,.19,.04,DARK,plane,10)
        for j in range(8):
            a = j*pi/4
            d = u*cos(a)+Y*sin(a)
            v = d.cross(nn)*.045
            quad(p,[boss+d*.32-v,boss+d*.54,boss+d*.32+v],HONEY,None,nn)
    # Wrought-iron arm anchored to the front wall; two chains hang along the board width (Z).
    p.box(3.58,5.32,3.04,.24,.38,.12,DARK)
    p.box(3.58,5.42,3.74,.12,.12,1.56,DARK)
    beam(p,Vector((3.58,5.02,3.10)),Vector((3.58,5.38,4.12)),.08,.08,DARK,Z)
    bc = Vector((3.58,4.50,3.88))
    p.panel(bc,1.24,.86,.09,GOLD,radius=.11,plane=(Z,Y))
    for dz in (-.32,.32):
        p.rod(Vector((3.58,5.37,3.88+dz)),Vector((3.58,4.90,3.88+dz)),.019,GOLD,6)
    # Thick rounded board with a raised gold rim; hollow tankard handle drawn on both faces.
    for side in (-1,1):
        hn = X*side
        hu = -Z*side
        p.panel(bc+hn*.047,1.10,.72,.02,'203b3a',radius=.085,plane=(Z,Y))
        base = bc+hn*.062
        def ink(pts,col): quad(p,[base+hu*x+Y*y for x,y in pts],col,None,hn)
        ink([(-.24,-.22),(.10,-.22),(.10,.17),(-.24,.17)],'f2b445')
        # C-shaped handle bars leave the inner handle window open to the dark board.
        ink([(.10,.10),(.26,.10),(.26,.16),(.10,.16)],'f2b445')
        ink([(.20,-.13),(.26,-.13),(.26,.11),(.20,.11)],'f2b445')
        ink([(.10,-.18),(.26,-.18),(.26,-.12),(.10,-.12)],'f2b445')
        quad(p,[base+hn*.004+hu*x+Y*y for x,y in [(-.24,.15),(.10,.15),(.10,.20),(-.24,.20)]],'fff0cf',None,hn)
        for fx in (-.19,-.065,.055):
            p.disc(base+hu*fx+Y*.21+hn*.009,.072,.024,CREAM,(hu,Y),8)
        ink([(-.33,-.30),(.33,-.30),(.33,-.265),(-.33,-.265)],GOLD)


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
        side_bay(p,g,s)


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
    p.box(0,3.03,3.59,8.44 if not p.distant else 7.6,.24,1.32,OAK)
    if p.distant:
        for y in [3.24,4.07]:
            p.box(0,y,4.12,7.6,.115,.14,HONEY)
        return
    for y in [3.24,4.07]:
        p.box(0,y,4.12,8.08,.115,.14,HONEY)
    for s in [-1,1]:
        geraniums(p,Vector((2.15*s,3.58,4.28)),1.94)
    for i in range(27):
        x = (i-13)*.3
        p.solid((x,3.65,4.12),lambda _:[(-.08,-.41),(.08,-.41),(.042,-.15),
                 (.1,0),(.043,.18),(.09,.41),(-.09,.41),(-.043,.18),(-.1,0),(-.042,-.15)],.078,OAK)
    p.panel((0,3.13,4.29),1.63,.58,.14,'283e4c',.15)
    p.text('INN',(0,3.13,4.38),.94,.31,.02,GOLD,font=bpy.data.fonts[0])
    inn_gallery(p,g)


def cottage(p,g):
    opening(p,g,Vector((1.18,.18,3.08)),X,1.19,2.28,'953d34',door=True)
    opening(p,g,Vector((-1.59,.86,3.08)),X,1.42,1.56,'b64834',True)
    if not p.distant:
        geraniums(p,Vector((-1.59,.86,3.38)),1.65)
        lodge_porch(p,g)
    else:
        roof(p,Vector((1.18,2.5,3.53)),1.42,.78,1.3,0,SLATE)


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
        if not distant and name=='Bakery':
            opening(p,g,c+u*offset+Y*.56+n*s*.03,s*u,.98,1.38,paint,lit=True)
        elif distant and name=='Bakery':
            opening(p,g,c+u*offset+Y*.56+n*s*.03,s*u,.98,1.38,paint,lit=False)
        elif not distant and name=='Lodge':
            round_window(p,g,c+u*offset+Y*1.12+n*s*.02,s*u,.55,lit=True)
            p.disc(c+u*offset+Y*2.22+n*s*.05,.2,.06,GOLD,(s*u,Y),10)
        else:
            opening(p,g,c+u*offset+Y*.32+n*s*.092,s*u,.91,1.36,paint,lit=s>0)
        if distant: continue
        for i in range(9):
            a = u*s*r+n*((i-4)*d*.235)+Y*(h-.29)
            beam(p,a-Y*.4,a+u*s*.41+Y*.04,.113,.128,OAK,u)
    for y in [.64,h]+([] if low else [3.05]):
        p.box(0,y-(.09 if y==h else 0),0,7.22,.18,6.21,OAK)
    if not distant:
        # Cool recessed shadow bands directly under the eaves.
        p.box(0,h-.33,3.06,6.9,.22,.2,'2f4356')
        p.box(0,h-.33,-3.06,6.9,.22,.2,'2f4356')
        p.box(3.56,h-.33,0,.2,.22,6.12,'2f4356')
        p.box(-3.56,h-.33,0,.2,.22,6.12,'2f4356')
    for axis,distance in [(X,3),(-X,3),(Z,3.5),(-Z,3.5)]:
        for level in range(1 if low else 2):
            if axis==X and not level: continue
            for s in [-1,1]:
                if name=='Bakery' and distance>3 and not level:
                    # Narrow flanking lights leave the curved glass bay clear on near and far.
                    c = axis.cross(Y)*(distance+.062)+axis*s*2.25
                    opening(p,g,c+Y*.94,axis,.82,1.49,paint,False,lit=True)
                    continue
                c = axis.cross(Y)*(distance+.062)+axis*s*(1.52 if distance>3 else 1.97)
                y = (.94 if not level else (3.84 if name=='Bakery' else 3.58))
                opening(p,g,c+Y*y,axis,1.12,1.49,paint,True,lit=s>0 or axis==X or not level)
            if name=='Bakery' and distance>3 and not level and distant:
                # Far dark bay band mirrors the near curved glazing and shared sill line.
                outn = axis.cross(Y)
                patch(p,outn*(distance+.008)+Y*1.69,axis,Y,2.24,1.38,COPPER)
                patch(p,outn*(distance+.01)+Y*.94,axis,Y,2.34,.12,CREAM)
            if not low and level and not distant:
                c = axis.cross(Y)*(distance+.06)+Y*3.14
                for s in [-1,1]:
                    beam(p,c+axis*s*.81,c+axis*s*.81+Y*(h-3.17),.125,.135,OAK,axis)
                    beam(p,c+axis*s*.78+Y*(h-4.14),c+Y*(h-3.17),.11,.11,HONEY,axis)
    if name=='Bakery' and not distant:
        # Large full wheat roundel between the 2nd-floor twin windows, clear of timber braces.
        for s in (-1,1):
            medallion_wheat(p,Vector((0,4.30,s*2.99)),X*s,1.02)
    if long: inn(p,g,h)
    elif low: cottage(p,g)
    else: bakery(p,g)
    # Stepped flue with a pair of terracotta pots.
    c = Vector((2.35 if long else 1.87,h+rise+.39,-1.06))
    p.box(*(c-Y*1.64),.87,3.28,.76,'b65a42')
    if distant:
        for s in (-1,1):
            q = c+X*.245*s
            p.disc(q+Y*.284,.2,.568,'a64a32',FLAT,8)
        return (p,)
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
        for sx in (-1,1):
            for sy in (-1,1):
                sp = center+u*(sx*1.34)+Y*(sy*1.34)+n*.235
                quad(p,[sp+u*x+Y*y for x,y in [(0,-.1),(.075,0),(0,.1),(-.075,0)]],GOLD,None,n)
        p.box(*(u*1.92+n*1.92+Y*12.1),.44,2.93,.44,OAK)
        # Open bell chamber with a carved arch and gilded inner reveal.
        for z,col,r in [(1.93,HONEY,1.69),(2.09,OAK,1.56)]:
            pts = [(r,2.64),(-r,2.64)]+[(-r*cos(j*pi/16),1.21+1.17*sin(j*pi/16)) for j in range(17)]
            p.solid(n*z+Y*10.76,lambda _:pts,.18,col,plane)
        # Stone imposts tie the arch spring into the posts; voussoirs stay on the spandrel face.
        for su in (-1,1):
            p.panel(n*2.06+u*(su*1.63)+Y*12.38,.60,.64,.28,'c98e5a',plane=(u,Y))
        ac = n*2.212+Y*11.97
        t0 = .56
        for j in range(9):
            a0,a1 = t0+j*(pi-2*t0)/9,t0+(j+1)*(pi-2*t0)/9
            pts = [ac+u*(k*1.56*cos(a))+Y*(k*1.17*sin(a))
                   for a,k in [(a0,1.02),(a1,1.02),(a1,1.16),(a0,1.16)]]
            quad(p,pts,'e7b87e' if j%2 else 'bd8452',None,n)
        ks = ac+n*.006+Y*1.26
        quad(p,[ks+u*x+Y*y for x,y in [(-.12,-.14),(.12,-.14),(.15,.14),(-.15,.14)]],GOLD,None,n)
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
    skirt = [(13.49,3.96),(13.72,3.99),(14.16,2.78),(14.82,1.94),(15.13,1.78)]
    rings(p,skirt,[COPPER,'43867d','38786e','396870'],4)
    # Raised copper course collars, plus hip ridges and standing seams bent per skirt segment.
    rings(p,[(13.77,3.93),(13.84,3.87),(13.91,3.72)],['244f4f','e0a23e','43867d'],4)
    rings(p,[(14.2,2.79),(14.26,2.74),(14.33,2.62)],['244f4f','d68f34','38786e'],4)
    def skirt_pt(y,r,j,f):
        a0,a1 = (j-.5)*pi/2,(j+.5)*pi/2
        c0 = Vector((sin(a0)*r,0,cos(a0)*r))
        return c0.lerp(Vector((sin(a1)*r,0,cos(a1)*r)),f)+Y*y
    slope_levels = skirt[1:]
    for j in range(4):
        fn = (skirt_pt(0,1,j,0)+skirt_pt(0,1,j,1)).normalized()
        for (y0,r0),(y1,r1) in zip(slope_levels,slope_levels[1:]):
            # Hip ridge and standing seams are rebuilt between every adjacent profile ring.
            pa,pb = skirt_pt(y0,r0,j,0),skirt_pt(y1,r1,j,0)
            oa = Vector((pa.x,0,pa.z)).normalized()*.012
            ob = Vector((pb.x,0,pb.z)).normalized()*.012
            beam(p,pa+oa,pb+ob,.095,.095,'d88b38')
            for f in (.21,.5,.79):
                beam(p,skirt_pt(y0,r0,j,f)+fn*.012,skirt_pt(y1,r1,j,f)+fn*.012,
                     .06,.065,GOLD if f==.5 else '1f4d4c')
    rings(p,[(15.12,1.28),(15.26,1.32),(15.38,.91),(15.82,1.08),(16.22,1.03),
             (16.72,.78),(17.34,.4),(18.37,.068)],['387771','539688','326368','4a8a7d'],16)
    for h,r in [(15.2,1.35),(15.51,1.02),(18.27,.2)]:
        p.disc(Y*h,r,.11,GOLD,FLAT,16)
    p.rod(Y*18,Y*19.92,.048,OAK)
    p.disc(Y*19.87,.12,.19,GOLD,FLAT,10)
    p.solid(Y*19.26,lambda _:[(0,-.45),(.64,-.57),(1.95,-.26),(1.25,.03),
            (2.12,.56),(.67,.32),(0,.44)],.048,'db4127')
    return p,g


EXPECTED = ['Bakery','BakeryLight','BakeryFar','Lodge','LodgeLight','LodgeFar',
            'Inn','InnLight','InnFar','Belfry','BelfryLight']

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

# Both fresh and export-only runs export only the agreed assemblies and verify them.
objects = [bpy.data.objects.get(name) for name in EXPECTED]
missing = [name for name,obj in zip(EXPECTED,objects) if obj is None or obj.type!='MESH']
if missing:
    raise RuntimeError('Missing hamlet mesh objects: '+', '.join(missing))
for name,obj in zip(EXPECTED,objects):
    if not obj.data.polygons or not obj.data.color_attributes:
        raise RuntimeError('Unpainted or empty hamlet mesh: '+name)
bpy.ops.object.select_all(action='DESELECT')
for obj in objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = objects[0]
bpy.ops.export_scene.gltf(filepath=str(ROOT/'assets/environment/hamlet.glb'),export_format='GLB',
    use_selection=True,export_animations=False,export_materials='NONE',export_vertex_color='ACTIVE',
    export_normals=False)



