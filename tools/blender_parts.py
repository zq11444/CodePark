"""Editable vertex-colour components shared by the two CodePark Blender scenes."""
from math import cos, sin, pi

import bpy
from mathutils import Vector

X, Y, Z = (Vector(v) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1)))
FRONT, SIDE, FLAT = (X, Y), (-Z, Y), (X, -Z)


def rgb(code):
    def linear(c):
        return c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4
    return tuple(linear(int(code[i:i+2], 16)/255) for i in (0, 2, 4)) + (1,)


class Part:
    """A separate editable object per assembly with per-vertex enamel colours."""
    def __init__(self, name):
        self.name = name
        self.vertices, self.faces, self.colors = [], [], []
        self.boxes = []
        self.lamps = []

    def point(self, p, color):
        self.vertices.append((p.x, -p.z, p.y))
        self.colors.append(color)
        return len(self.vertices)-1

    def solid(self, center, contour, depth, color, plane=FRONT, bevel=0):
        u, v = plane
        axis = u.cross(v)
        origin = Vector(center)
        col = rgb(color)
        sections = [(-depth/2, 0), (depth/2, 0)]
        if bevel:
            sections = [(-depth/2, bevel), (-depth/2+bevel, 0),
                        (depth/2-bevel, 0), (depth/2, bevel)]
        for j, (d, inset) in enumerate(sections):
            ring = [self.point(origin + axis*d + u*x + v*y, col) for x, y in contour(inset)]
            if j:
                for i in range(len(ring)):
                    self.faces.append((prev[i-1], prev[i], ring[i], ring[i-1]))
            else:
                self.faces.append(tuple(reversed(ring)))
            prev = ring
        self.faces.append(tuple(ring))

    def panel(self, center, w, h, depth, color, radius=0, plane=FRONT, bevel=0):
        def profile(inset):
            a, b = w/2-inset, h/2-inset
            r = min(radius, a, b)
            if not r:
                return [(-a,-b), (a,-b), (a,b), (-a,b)]
            pts = []
            for j, (sx, sy) in enumerate(((1,1), (-1,1), (-1,-1), (1,-1))):
                for k in range(6):
                    t = (j + k/5)*pi/2
                    pts.append(((a-r)*sx + cos(t)*r, (b-r)*sy + sin(t)*r))
            return pts
        self.solid(center, profile, depth, color, plane, bevel)

    def box(self, x, y, z, w, h, d, color, bevel=0):
        self.panel((x,y,z), w, h, d, color, bevel=bevel)

    def disc(self, p, radius, depth, color, plane=FLAT, sides=24, bevel=0):
        def circle(b):
            return [((radius-b)*cos(i*2*pi/sides), (radius-b)*sin(i*2*pi/sides))
                    for i in range(sides)]
        self.solid(p, circle, depth, color, plane, bevel)

    def rod(self, a, b, r, color, sides=10):
        a, b = Vector(a), Vector(b)
        axis = (b-a).normalized()
        u = axis.orthogonal().normalized()
        self.disc((a+b)/2, r, (b-a).length, color, (u, axis.cross(u)), sides)

    def text(self, label, center, width, height, depth, color, plane=FRONT, *, font):
        data = bpy.data.curves.new(label, "FONT")
        data.font = font
        data.body = label
        data.space_character = 1.055
        data.resolution_u = 4
        data.extrude = depth/2
        obj = bpy.data.objects.new(label, data)
        bpy.context.scene.collection.objects.link(obj)
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        u, v = plane
        xs, ys = ([p.co[i] for p in mesh.vertices] for i in (0, 1))
        mx, my = (max(xs)+min(xs))/2, (max(ys)+min(ys))/2
        sx, sy = width/(max(xs)-min(xs)), height/(max(ys)-min(ys))
        base = len(self.vertices)
        col = rgb(color)
        for vertex in mesh.vertices:
            x, y, z = vertex.co
            self.point(Vector(center) + u*((x-mx)*sx) + v*((y-my)*sy) + u.cross(v)*z, col)
        self.faces.extend(tuple(base+i for i in f.vertices) for f in mesh.polygons)
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.curves.remove(data)
        bpy.data.meshes.remove(mesh)

    def collider(self, x, z, w, d):
        self.boxes.extend((x-w/2, z-d/2, x+w/2, z+d/2))

    def create(self, collection, *, image_path=None, uv_at=None, emission=0):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        if mesh.validate():
            raise ValueError("Invalid mesh in " + self.name)
        colors = mesh.color_attributes.new(name="Enamel", type="BYTE_COLOR", domain="POINT")
        for slot, c in zip(colors.data, self.colors):
            slot.color = c
        mat = bpy.data.materials.new(self.name)
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        paint = nodes.new("ShaderNodeVertexColor")
        paint.layer_name = "Enamel"
        paint.location = (-660, 100)
        color = paint.outputs["Color"]
        bsdf = nodes.get("Principled BSDF")
        if image_path:
            uv = mesh.uv_layers.new(name="UVMap")
            for loop in mesh.loops:
                uv.data[loop.index].uv = uv_at(*self.vertices[loop.vertex_index])
            image = nodes.new("ShaderNodeTexImage")
            image.image = bpy.data.images.load(str(image_path), check_existing=True)
            if not image.image.packed_file:
                image.image.pack()
            image.location = (-730, -130)
            mix = nodes.new("ShaderNodeMixRGB")
            mix.blend_type = 'MULTIPLY'
            mix.inputs[0].default_value = 1
            mix.location = (-340, 120)
            links.new(color, mix.inputs[1])
            links.new(image.outputs["Color"], mix.inputs[2])
            color = mix.outputs[0]
        if emission:
            links.new(color, bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = emission
        links.new(color, bsdf.inputs["Base Color"])
        mesh.materials.append(mat)
        obj = bpy.data.objects.new(self.name, mesh)
        collection.objects.link(obj)
        if self.boxes:
            obj["boundsXZ"] = self.boxes
        if self.lamps:
            obj["lightsXYZ"] = self.lamps
        print(self.name, len(mesh.loop_triangles), "triangles")
        return obj


def garden_details(plants, rng):
    def leaf(p,d,size):
        v = d.normalized()*size
        u = Vector((-v.y,v.x,0))*.52
        color = rng.choice(("77ac35","95bb3a","437a34","bed94c","598f43","96cb5c"))
        center = plants.point(p+.48*v+Z*.048,rgb(color))
        ring = [plants.point(p+a*v+b*u,rgb(color if b>0 else "4c852c"))
                for a,b in ((0,0),(.18,-.76),(.52,-.88),(1,0),(.52,.88),(.18,.76))]
        for j in range(6):
            plants.faces.append((center,ring[j-1],ring[j]))
    def flower(p):
        for j in range(5):
            a=j*2*pi/5
            plants.disc(p+(X*cos(a)+Y*sin(a))*.055,.047,.031,"fff6d3",FRONT,6)
        plants.disc(p+Z*.026,.04,.029,"ffb428",FRONT,8)
    return leaf, flower
