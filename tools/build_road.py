"""Build the CodePark roads from the surveyed centrelines, in Blender metres."""
import json
from dataclasses import dataclass
from math import cos, floor, pi, sin
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "resources/terrain/codepark-meadow.blend"
GLB = ROOT / "assets/environment/codepark-road.glb"
AGGREGATE = GLB.with_name("asphalt_pit_lane_diff_1k.jpg")
ASPHALT = "MainRoad_Ribbon"
SHOULDER = "MainRoad_Shoulder"
DIRT = "GravelRoad_Ribbon"
STRIPES = "MainRoad_Markings"
SKIRT = "Road_Foundation"
PLANTS = "Road_Wildflowers"
START = "MainRoad_StartMarking"
RAILS = "Parkway_Rails"
WHITE = (.79, .76, .66)
AMBER = (.93, .59, .18)


def tone(rgb, k):
    return tuple(c * k for c in rgb)


def blend(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def smooth(t):
    t = min(1, max(0, t))
    return t*t*(3 - 2*t)


def xy(sample):
    return Vector((sample["x"], sample["z"]))


def world(p, y):
    # Blender Z-up, glTF Y-up. The horizontal survey uses game X and Z.
    return (p.x, -p.y, y)


def left(v):
    return Vector((-v.y, v.x))


def tangent(samples, i):
    return (xy(samples[min(i + 1, len(samples)-1)]) - xy(samples[max(i-1, 0)])).normalized()


def ground(p):
    size = plan["size"]
    x, z = p.x + size/2, p.y + size/2
    i, j = floor(x), floor(z)
    if not (0 <= i < size and 0 <= j < size):
        raise ValueError(f"Road outside terrain at {p}")
    a = j * (size+1) + i
    h = plan["heights"]
    u, v = x-i, z-j
    if u+v <= 1:
        return (1-u-v)*h[a] + u*h[a+1] + v*h[a+size+1]
    return (u+v-1)*h[a+size+2] + (1-v)*h[a+1] + (1-u)*h[a+size+1]


class Layer:
    """An editable mesh with one vertex-colour material and world-scale UVs."""
    def __init__(self, name):
        self.name = name
        self.points, self.faces, self.colors = [], [], []

    def vertex(self, p, y, color):
        self.points.append(world(p, y))
        self.colors.append((*color, 1))
        return len(self.points)-1

    def bridge(self, a, b, mouth=None):
        for i in range(len(a)-1):
            if mouth:
                # Match the denser spacing on the main road across the junction.
                p, h = mouth[i-3.5]
                m = self.vertex(p, h, (.28,.21,.127))
                self.faces.extend(((a[i], m, b[i]), (m, b[i+1], b[i]), (m, a[i+1], b[i+1])))
                continue
            if a[i] != a[i+1]:
                self.faces.append((a[i], a[i+1], b[i]))
            if b[i] != b[i+1]:
                self.faces.append((a[i+1], b[i+1], b[i]))

    def create(self, collection):
        data = bpy.data.meshes.new(self.name)
        data.from_pydata(self.points, [], self.faces)
        data.update()
        if data.validate():
            raise ValueError("Invalid mesh: " + self.name)
        surface = self.name in (ASPHALT, DIRT, SHOULDER)
        for face in data.polygons:
            face.use_smooth = surface
            if (surface or self.name in (STRIPES, START)) and face.normal.z <= 0:
                raise ValueError(f"Fold in {self.name} at {face.index}: {face.center}")
        attr = data.color_attributes.new(name="Color", type="BYTE_COLOR", domain="POINT")
        for slot, rgba in zip(attr.data, self.colors):
            slot.color = rgba
        if surface:
            uv = data.uv_layers.new(name="RoadUV")
            for loop in data.loops:
                x, y, _ = self.points[loop.vertex_index]
                uv.data[loop.index].uv = (x / 4, y / 4)
        mat = bpy.data.materials.new(self.name)
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        nodes = mat.node_tree.nodes
        paint = nodes.new("ShaderNodeVertexColor")
        paint.layer_name = "Color"
        paint.location = (-430, 280)
        bsdf = nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value = .95
        links = mat.node_tree.links
        color = paint.outputs["Color"]
        if self.name in (ASPHALT, SHOULDER):
            image = nodes.new("ShaderNodeTexImage")
            image.image = bpy.data.images.load(str(AGGREGATE), check_existing=True)
            image.image.colorspace_settings.name = 'Non-Color'
            if not image.image.packed_file:
                image.image.pack()
            image.location = (-1100, 40)
            values = nodes.new("ShaderNodeMapRange")
            values.location = (-760, 40)
            values.inputs['To Min'].default_value = .56
            values.inputs['To Max'].default_value = 2.05
            links.new(image.outputs["Color"], values.inputs["Value"])
            paint.location = (-730, 320)
            mix = nodes.new("ShaderNodeMixRGB")
            mix.blend_type = 'MULTIPLY'
            mix.location = (-420, 240)
            mix.inputs[0].default_value = 1
            links.new(color, mix.inputs[1])
            links.new(values.outputs[0], mix.inputs[2])
            color = mix.outputs[0]
        links.new(color, bsdf.inputs["Base Color"])
        data.materials.append(mat)
        obj = bpy.data.objects.new(self.name, data)
        collection.objects.link(obj)
        return obj


@dataclass
class Section:
    edges: dict
    height: float
    crown: float
    index: float | None = None

    def point(self, t):
        return self.edges[-1][0].lerp(self.edges[1][0], (1+t)*.5)


def section(samples, i):
    sample = samples[i]
    n = left(tangent(samples, i))
    edges = {s: (xy(sample) + n * (s * sample["halfWidth"]), n*s) for s in (-1, 1)}
    return Section(edges, sample["y"]+.052, .024, i)


def smooth_sections(samples, first, last):
    # Interpolate the two edge rails, not just the centreline. Even the inside of
    # a tight curve stays tangent to the stripes and shoulder.
    rails = [section(samples, i) for i in range(first-1, last+2)]
    for a, b, c, d in zip(rails, rails[1:], rails[2:], rails[3:]):
        yield b
        edges = {}
        for side in (-1, 1):
            p, q, r, s = (row.edges[side][0] for row in (a, b, c, d))
            point = (q+r)*.5625 - (p+s)*.0625
            normal = (b.edges[side][1]+c.edges[side][1]).normalized()
            edges[side] = (point, normal)
        h = (b.height+c.height)*.5625 - (a.height+d.height)*.0625
        yield Section(edges, h, b.crown, b.index+.5)
    yield rails[-2]


def cubic(a, b, c, d, t):
    u = 1-t
    return a*(u**3) + b*(3*u*u*t) + c*(3*u*t*t) + d*(t**3)


def turn_pad(samples, seam, direction, radius):
    """Sweep both edges from the seam into a tangent arc and a shared rear tip."""
    center = xy(samples[-1 if direction > 0 else 0])
    along = (center - xy(samples[seam])).normalized()
    across = left(along)*direction
    into_pad = tangent(samples, seam)*direction
    start = section(samples, seam)
    angle = .76
    steps = 60
    curves = {}
    for side, (a, _) in start.edges.items():
        lateral = across*side
        d = center + (lateral*cos(angle) - along*sin(angle))*radius
        h = (d-a).length * .36
        curves[side] = (a, a + into_pad*h, d - (lateral*sin(angle) + along*cos(angle))*h, d)
    pad = []
    for j in range(1, 21):
        t = j/20
        edges = {}
        for s, controls in curves.items():
            p = cubic(*controls, t)
            v = (cubic(*controls, t+.001)-cubic(*controls, t-.001)).normalized()
            edges[s] = (p, left(v)*(s*direction))
        pad.append(Section(edges, start.height, start.crown*(1-smooth(t))))
    for j in range(1, steps+1):
        theta = angle - (angle+pi/2)*j/steps
        edges = {}
        for s in (-1, 1):
            n = across*(s*cos(theta))-along*sin(theta) if j < steps else along
            edges[s] = (center+n*radius, n)
        pad.append(Section(edges, start.height, 0))
    return pad


def shoulder_point(row, s, d):
    p, normal = row.edges[s]
    return p + normal*d


def starting_grid():
    """Drape each checker and the strokes of the START stencil on the actual crown."""
    sheet = BVHTree.FromPolygons(asphalt.points, asphalt.faces, all_triangles=True)
    samples, i = plan["main"]["samples"], plan["startRow"]
    center, forward = xy(samples[i]), tangent(samples, i)
    across = left(forward)

    def vertex(x, z, color):
        p = center + forward*z + across*x
        hit = sheet.ray_cast(world(p, 4), (0, 0, -1))[0]
        return grid.vertex(p, hit.z+.009, color)

    def bar(x, z, w, h, color, lean=0):
        a, b, c, d = (vertex(px+lean*(pz+.4), pz, color)
                      for px, pz in ((x,z), (x+w,z), (x+w,z+h), (x,z+h)))
        grid.faces.extend(((a,b,c), (a,c,d)))

    for row in range(2):
        for col in range(14):
            color = (.024,.035,.04) if (col+row) % 2 else (.96,.95,.84)
            bar((col-7)*.4, .59+row*.4, .4, .4, color)
    # Each stroke runs from (bottom, x0, x1) to (top, x0, x1).
    # Sloping sides and clipped corners stay crisp even at bonnet height.
    letters = {
        "S": [(0,.16,4.05, 1.24,.16,5), (1.24,3.54,5, 2.76,3.54,5),
              (2.76,1,5, 4.14,0,4), (4.14,0,1.46, 5.76,0,1.46),
              (5.76,0,4.86, 7,.96,4.86)],
        "T": [(0,1.72,3.28, 5.65,1.72,3.28), (5.65,0,5, 7,0,5)],
        "A": [(0,-.25,1.23, 5.77,1.25,2.49), (0,3.77,5.25, 5.77,2.51,3.75),
              (5.77,1.25,3.75, 7,1.58,3.42), (1.4,1.536,3.464, 2.59,1.796,3.204)],
        "R": [(0,0,1.45, 7,0,1.45), (5.76,1.45,5, 7,1.45,4.01),
              (4,3.53,5, 5.76,3.53,5), (2.73,1.45,4.14, 4,1.45,5),
              (0,3.7,5.35, 2.73,2.02,3.64)]
    }
    for k, char in enumerate("START"):
        for z, l, r, top, a, b in letters[char]:
            pts = ((l,z), (r,z), (b,top), (a,top))
            i,j,m,n = (vertex((x+6.42*k-15.34)*.109 + (h-3.5)*.023,
                               (h-3.5)*.128-.32, WHITE) for x,h in pts)
            grid.faces.extend(((i,j,m), (i,m,n)))
    for s in (-1, 1):
        for j in range(3):
            bar(s*(1.99+j*.225)-.071, -.55, .142, .45, tone(AMBER, 1-j*.18), .19)


def edge_paint(a, b, side, trail, wear, previous):
    """Paint to the original inset. Let small flakes break away over the final metres."""
    if b.point(0).y >= trail - 1.75:
        return
    first = shoulder_point(a, side, -.235)
    last = shoulder_point(b, side, -.235)
    amount = smooth((b.point(0).y - trail + 5.4) / 3.65)
    count = max(1, round((last-first).length / .075)) if amount else 1
    for i in range(1 if previous else 0, count+1):
        t = i / count
        centre = first.lerp(last, t)
        axis = a.edges[side][1].lerp(b.edges[side][1], t) * side
        y = (a.height + a.crown*.13)*(1-t) + (b.height + b.crown*.13)*t + .008
        fade = smooth((a.point(0).y*(1-t) + b.point(0).y*t - trail + 5.4) / 3.65)
        if fade and wear.random() < fade**3 * .29:
            previous = None
            continue
        pigment = tone(WHITE, 1 - fade * wear.uniform(.56, .89)) if fade else WHITE
        line = [paint.vertex(centre + axis * (s * .054 * (1 - fade * wear.random())), y, pigment)
                for s in (-1, 1)]
        if previous:
            paint.bridge(previous, line)
        previous = line
    return previous


def build_main():
    samples = plan["main"]["samples"]
    first, last = plan["joinRow"], len(samples)-1
    rows = list(reversed(turn_pad(samples, first, -1, 5.78)))
    rows.extend(smooth_sections(samples, first, last-1))
    rows.append(section(samples, last))
    # Let the crown run out on the compacted gravel before the terrain takes over.
    trail = plan["trailStart"]
    for row in rows:
        taper = smooth((row.point(0).y - trail + 1.5) / 4)
        row.height -= .042 * taper
        row.crown *= 1 - taper
    mouth = {}
    junction = plan["main"]["junctionIndex"]
    width = plan["main"]["shoulder"]
    previous = None
    for j, row in enumerate(rows):
        # A shallow crown and two broad, slightly polished wheel paths per lane.
        strip = []
        for t in (-1, -.91, -.76, -.56, -.32, -.12, 0, .12, .32, .56, .76, .91, 1):
            if strip and j == 0:
                strip.append(strip[0])
                continue
            lane = .94 + .095*cos(t*4*pi+.2*sin(j*.2)) - .14*abs(t)**8
            shade = 1 + (lane-1)*row.crown/.024 + .024*sin(j*.14+3*t)
            y = row.height + row.crown*(1-t*t)
            p = row.point(t)
            base = blend((.069,.09,.125), (.38,.239,.119), smooth((p.y-trail+.45)/2.45))
            strip.append(asphalt.vertex(p, y, tone(base, shade)))
        if previous:
            asphalt.bridge(previous, strip)
        previous = strip
    wear = Random(1931)
    for side in (-1, 1):
        last_strip = last_paint = last_skirt = None
        next_bloom = rng.uniform(.6, 1.9)
        for j, row in enumerate(rows):
            dist = abs(row.index-junction) if side == 1 and row.index is not None else 100
            fade = smooth((4-dist)/2)
            # Roll the asphalt edge down into the meadow, except at the dirt fork.
            end = shoulder_point(row, side, width)
            low = max(ground(end)+min(.012, row.height*.6), row.height-.027) + fade*.018
            if dist <= 4:
                mouth[junction-row.index] = (end, low)
            band = [
                shoulder.vertex(row.edges[side][0], row.height, (.049,.057,.07)),
                shoulder.vertex(shoulder_point(row, side, width*.58),
                                row.height-min(.01, row.height*.25)+fade*.006, (.036,.041,.05)),
                shoulder.vertex(end, low, blend((.023,.028,.033), (.28,.21,.127), fade))]
            if side < 0:
                band.reverse()
            if last_strip:
                shoulder.bridge(last_strip, band)
            last_strip = band
            wall = [skirt.vertex(end, h, c) for h, c in (
                (low, (.025,.03,.034)), (low-.19, (.02,.018,.013)))]
            if last_skirt and dist >= 4 and last_dist >= 4:
                last_paint = edge_paint(rows[j-1], row, side, trail, wear, last_paint)
                skirt.bridge(last_skirt, wall)
                if dist > 5 and last_dist > 5:
                    next_bloom = meadow(rows[j-1], row, side, width, next_bloom)
            else:
                last_paint = None
            last_skirt, last_dist = wall, dist
    # Dashes are measured along the road, including the bend into each hill.
    for i in range(plan["startRow"]+4, last-1, 5):
        if samples[i+2]["z"] > trail - 4:
            break
        prev = None
        for row in smooth_sections(samples, i, i+2):
            # Measure each dash about its own centre even as the lane narrows.
            normal = (row.edges[1][0] - row.edges[-1][0]).normalized()
            pair = [paint.vertex(row.point(0) + normal * (.059*s),
                                 row.height+row.crown+.008, AMBER) for s in (-1, 1)]
            if prev:
                paint.bridge(prev, pair)
            prev = pair
    return mouth


def build_branch(mouth):
    samples = plan["gravel"]["samples"]
    last = len(samples)-13
    width = plan["gravel"]["shoulder"]
    rows = [section(samples, i) for i in range(5, last+1)]
    rows.extend(turn_pad(samples, last, 1, 4.48))
    previous = prev_wall = None
    for j in range(-5, len(rows)):
        row = rows[max(0, j)]
        band, walls = [], []
        for i in range(-4, 5):
            if -3 < i <= 3 and j == len(rows)-1:
                band.append(band[1])
                continue
            s = 1 if i > 0 else -1
            u = abs(i)
            d = width if u == 4 else 0
            p = shoulder_point(row, s, d) if u == 4 else row.point(i/3)
            intensity = row.crown/.024
            c = [(.291,.192,.094), (.37,.263,.144), (.344,.231,.116),
                 (.261,.175,.081), (.118,.119,.039)][u]
            c = blend((.314,.215,.121), c, intensity if u < 3 else 1)
            y = row.height + (0, -.009, -.005, -.012, -.034)[u] * intensity
            if u == 4:
                y = max(ground(p)+.012, row.height-.034)
            if j < 0:
                # Tangent fillets at the two outside corners. All nine vertices
                # of the entrance coincide with the main shoulder, including Y.
                a, h = mouth[i]
                b = a + (mouth[i-s][0]-a)*.99 if u == 4 else a+(p-a)*.31
                t = (j+5)/5
                p = cubic(a, b, p-tangent(samples, 5)*1.26, p, t)
                y = h+(y-h)*smooth(t)
                c = blend((.28,.21,.127), c, t)
            if j == len(rows)-1 and i == 4:
                band.append(band[0])
            else:
                variation = .98 + .041*sin(p.x*1.13 + p.y*.42)*cos(p.y*1.64)
                band.append(dirt.vertex(p, y, tone(c, variation)))
            if u == 4:
                walls.append([skirt.vertex(p, height, (.094,.071,.03)) for height in (y, y-.19)])
        if previous:
            dirt.bridge(previous, band, mouth if j == -4 else None)
            for a, b in zip(prev_wall, walls):
                skirt.bridge(a, b)
        if j > 0:
            for side in (-1, 1):
                verge(rows[j-1], row, side, width)
        previous, prev_wall = band, walls


def tuft(p, scale):
    y = ground(p)
    light = rng.uniform(.81, 1.39)
    for i in range(8):
        angle = i*pi/4 + rng.uniform(0, .55)
        v = Vector((cos(angle), sin(angle))) * scale
        w = left(v)*.145
        tip = p+v*rng.uniform(.23, .81)
        h = y + rng.uniform(.51, 1.08)*scale
        color = tone((.344,.63,.068), light)
        a = plants.vertex(p-w, y-.016, (.09,.26,.022))
        b = plants.vertex(p+w, y-.016, (.11,.269,.024))
        # Give the taller blades a bright, bent tip against the dark road.
        if h-y > .18 and i % 2:
            mid = p.lerp(tip, .32)
            c = plants.vertex(mid-w*.68, y+(h-y)*.62, color)
            d = plants.vertex(mid+w*.68, y+(h-y)*.62, color)
            plants.faces.extend(((a,b,c), (c,b,d)))
            a, b = c, d
            color = tone((.52,.78,.096), light)
        plants.faces.append((a, b, plants.vertex(tip, h, color)))


def meadow(a, b, s, width, next_bloom):
    # Measure spacing on each outer edge so the inside of a bend stays airy.
    start, end = (shoulder_point(row, s, width) for row in (a, b))
    length = (end-start).length
    density = .5 + .24*sin(start.x*2.69+start.y*1.19) + .26*cos(start.y*2.69-start.x*1.19)

    def scatter(t, d):
        n = a.edges[s][1].lerp(b.edges[s][1], t).normalized()
        return start.lerp(end, t) + n*d

    for _ in range(floor(length*11*min(1, .33+density) + rng.random())):
        p = scatter(rng.random(), .045+1.34*rng.random()**1.52)
        if max(abs(p.x), abs(p.y)) < 89.75:
            tuft(p, rng.uniform(.105, .32)*(.76+.52*density))
    if next_bloom <= length:
        center = scatter(next_bloom/length, rng.uniform(.3, .93))
        along = (end-start).normalized()
        white, yellow, peach = (.99,.96,.79), (.99,.64,.052), (.99,.61,.51)
        tint = rng.choices((white, yellow, peach), weights=(7, 2, 1))[0]
        for k in range(rng.randint(4, 8)):
            p = center + along*rng.uniform(-.615,.615) + left(along)*rng.uniform(-.24,.24)
            if max(abs(p.x), abs(p.y)) < 89.75:
                tuft(p, rng.uniform(.18, .4))
                if k % 4:
                    flower(p, ground(p)+rng.uniform(.26, .41), yellow if k % 4 == 1 else tint)
        next_bloom += rng.uniform(1.38, 3.98)
    return next_bloom - length


def verge(a, b, s, width):
    # Short grass tufts and occasional wildflowers by the gravel road.
    start, end = (shoulder_point(row, s, width) for row in (a, b))
    length = (end-start).length
    density = .63 + .35*sin(start.x*1.44 + start.y*.97)
    count = floor(length * 5.7 * density + rng.random())
    for _ in range(count):
        t = rng.random()
        n = a.edges[s][1].lerp(b.edges[s][1], t).normalized()
        p = start.lerp(end, t) + n*rng.uniform(.09, .77)
        if max(abs(p.x), abs(p.y)) > 89.75:
            continue
        tuft(p, rng.uniform(.126, .315))
        if rng.random() < .085:
            for _ in range(rng.randint(2, 4)):
                q = p + Vector((rng.uniform(-.14, .14), rng.uniform(-.14, .14)))
                flower(q, ground(q)+rng.uniform(.2, .39))


def flower(p, y, color=None):
    color = color or rng.choice([(.98,.95,.76), (.99,.96,.86), (.98,.72,.103), (.92,.70,.88)])
    r = rng.uniform(.069, .132)
    root = ground(p)
    for axis in (Vector((.009, 0)), Vector((0, .009))):
        plants.faces.append(tuple(plants.vertex(q, h, (.17,.34,.028)) for q,h in
                                  ((p-axis, root-.01), (p+axis, root-.01), (p, y))))
    gold = (.99,.44,.024)
    center = plants.vertex(p, y+.024, gold)
    tilt = Vector((rng.uniform(-.5,.5), rng.uniform(-.5,.5)))
    spin = rng.random()*pi
    def petal(d, h, shade=color):
        return plants.vertex(p+d, y+h+tilt.dot(d), shade)

    rim = []
    for k in range(6):
        angle = spin + k*pi/3
        v = Vector((cos(angle), sin(angle)))*r
        w = left(v)
        rim.append(petal(v*.27-w*.156, .009, gold))
        a, b = petal(v*.27-w*.156, .009), petal(v*.27+w*.156, .009)
        c, d = petal(v*.89-w*.26, .025), petal(v*.89+w*.26, .025)
        plants.faces.extend(((a,c,b), (b,c,d), (c,petal(v,.03),d)))
    for k in range(6):
        plants.faces.append((center, rim[k-1], rim[k]))


def flowers_at_post(p, toward):
    # Irregular, denser banks of leaves at the feet of the timber posts.
    for _ in range(10):
        base = p + toward*rng.uniform(.13,.76) + left(toward)*rng.uniform(-.92,.92)
        y = ground(base)
        size = rng.uniform(.19,.44)
        shade = rng.uniform(.74,1.26)
        for i in range(7):
            angle = 2*pi*i/7 + rng.random()*.6
            v = Vector((cos(angle),sin(angle)))*size
            w = left(v)*.18
            b = base + v*.34
            tip = base + v*rng.uniform(.46,.99)
            high = y + size*rng.uniform(.69,1.18)
            green = tone((.153,.428,.034), shade)
            a = plants.vertex(base, y-.016, (.031,.114,.021))
            l = plants.vertex(b-w, (high+y)*.5, green)
            r = plants.vertex(b+w, (high+y)*.5, green)
            t = plants.vertex(tip, high, tone((.36,.59,.037), shade))
            plants.faces.extend(((a,l,r), (l,t,r)))
        if rng.random() < .42:
            flower(base, y+size+.09)


def timber(a, b, bottom_a, bottom_b, width, height, color):
    """Box section with an independent grade at either end."""
    n = left((b-a).normalized()) * (width/2)
    corners = [(a-n,bottom_a), (b-n,bottom_b), (b+n,bottom_b), (a+n,bottom_a)]
    rings = []
    for dy, shade in ((0,.74), (height,1.14)):
        rings.append([rails.vertex(p, h+dy, tone(color, shade)) for p,h in corners])
    lo, hi = rings
    for i in range(4):
        j = (i+1) % 4
        rails.faces.extend(((lo[i],hi[i],lo[j]), (lo[j],hi[i],hi[j])))
    rails.faces.extend(((lo[0],lo[1],lo[2]), (lo[0],lo[2],lo[3]),
                        (hi[0],hi[2],hi[1]), (hi[0],hi[3],hi[2])))


def scenic_rails():
    # Short stretches only. Parking entrances, the sculpture and fork stay open.
    samples = plan["main"]["samples"]
    segments = []
    for side, indices in [(-1, (8,11,14,17)), (1, (20,23,26,29,32)),
                          (1, (62,65,68,71,74)), (1, (116,119,122,125))]:
        previous = None
        for idx in indices:
            row = section(samples, idx)
            _, n = row.edges[side]
            p = shoulder_point(row, side, 2.58)
            axis = tangent(samples, idx)
            y = ground(p)
            # A dark protective foot, warm wooden post, end grain and amber reflector.
            for offset, width, height, c in [
                (-.11,.214,.29,(.067,.054,.04)),
                (.18,.194,.81,(.277,.135,.057)),
                (.99,.21,.044,(.115,.074,.045)),
                (1.034,.167,.021,(.446,.268,.124))]:
                u = axis * (width/2)
                timber(p-u,p+u,y+offset,y+offset,width,height,c)
            ctr = p-n*.102
            u = axis*.057
            timber(ctr-u,ctr+u,y+.827,y+.827,.023,.086,(.99,.556,.109))
            if previous:
                q, h = previous
                for dy in (.293, .633):
                    timber(q,p,h+dy,y+dy,.116,.152,(.352,.193,.083))
                    timber(q,p,h+dy+.152,y+dy+.152,.117,.018,(.484,.302,.147))
                segments.extend((q.x,q.y,p.x,p.y))
            previous = (p,y)
            flowers_at_post(p,-n)
    return segments


def preview_terrain():
    # A reference for editing slopes in Blender. The game owns its own terrain.
    reference = bpy.data.collections.new("Terrain reference (Blender only)")
    bpy.context.scene.collection.children.link(reference)
    mesh = Layer("Terrain reference")
    width = plan["size"] + 1
    half = plan["size"] // 2
    for i, y in enumerate(plan["heights"]):
        x, z = i % width - half, i // width - half
        tint = .91 + .13*sin(x*.52+z*.29) + .1*cos(z*.93-x*.16) + .06*sin(z*7+x*9)
        mesh.vertex(Vector((x, z)), y, tone((.157,.342,.046), tint))
        if i >= width and i % width:
            mesh.faces.extend(((i-width-1, i-1, i-width), (i-width, i-1, i)))
    mesh.create(reference).hide_select = True


def export():
    bpy.ops.object.select_all(action="DESELECT")
    for name in (ASPHALT, SHOULDER, DIRT, STRIPES, SKIRT, PLANTS, START, RAILS):
        bpy.data.objects[name].select_set(True)
    result = bpy.ops.export_scene.gltf(
        filepath=str(GLB), export_format='GLB', use_selection=True,
        export_yup=True, export_animations=False, export_materials='NONE',
        export_texcoords=True, export_vertex_color='ACTIVE', export_extras=True)
    if "FINISHED" not in result:
        raise RuntimeError("Road export failed")


if __name__ == "__main__":
    if "--export-only" not in sys.argv:
        if bpy.data.filepath:
            raise RuntimeError("Generate in a fresh Blender session, or use --export-only")
        plan = json.loads((ROOT/"artifacts/road-plan.json").read_text(encoding="utf8"))
        rng = Random(3012)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        layers = [Layer(n) for n in (ASPHALT, SHOULDER, DIRT, STRIPES, SKIRT, PLANTS, START, RAILS)]
        asphalt, shoulder, dirt, paint, skirt, plants, grid, rails = layers
        build_branch(build_main())
        starting_grid()
        segments = scenic_rails()
        collection = bpy.data.collections.new("CodePark Road")
        bpy.context.scene.collection.children.link(collection)
        for layer in layers:
            obj = layer.create(collection)
            print(layer.name, len(layer.faces), "triangles")
            if layer in (asphalt, dirt):
                key = "main" if layer is asphalt else "gravel"
                obj["route"] = [round(row[k], 4) for row in plan[key]["samples"]
                                for k in ("x", "y", "z", "halfWidth", "shoulder")]
            if layer is rails:
                obj["segments"] = segments
        preview_terrain()
        for area in bpy.context.screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.overlay.show_overlays = False
                space.shading.color_type = 'VERTEX'
                space.shading.light = 'FLAT'
                space.region_3d.view_location = (0, -3.6, 0)
                space.region_3d.view_rotation = Vector((-7, -14, -16)).to_track_quat('-Z', 'Y')
                space.region_3d.view_distance = 24
                space.region_3d.view_perspective = 'PERSP'
        bpy.context.scene.unit_settings.system = "METRIC"
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE), compress=True)
    export()
