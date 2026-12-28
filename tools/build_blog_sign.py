"""Build and export CodePark's three mobile cinemas in game coordinates (Y up)."""

from pathlib import Path
from math import pi, cos, sin
import sys
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_parts import Part, X, Y, Z, FRONT, SIDE, FLAT, rgb

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "resources/sign/codepark-stations.blend"
GLB = ROOT / "assets/environment/codepark-blog.glb"

SCREEN_X, SCREEN_Y = -2.045, 3.01
WIDTH = 4.87
HEIGHT = WIDTH * 10 / 16
# Same wheelbase at each stop. Centre the coach between the bumper and ladder.
CENTER_X, CENTER_Z = 0.47, 0.32
DEPTH_SCALE = 0.76

STATIONS = [
    ("灯的拾石记", "zengqing.icu", ROOT / "assets/blog-preview.png", "528579", "b85e3e"),
    ("神的网站", "yshenyi.ink", ROOT / "assets/yshenyi-about.jpg", "526e88", "49817f"),
    ("更多创意探索", "STATION 03", SOURCE.with_name("balloon.png"), "815c61", "d38a44"),
]
ink = "343139"
dark = "272637"
jade = STATIONS[0][3]
mint = "82ab90"
cream = "f7dfad"
gold = "d99449"
brown = "72422c"
light = "fff0af"


def panel(p, x, h, d, w, b, t, c, r=0):
    p.panel((x, h, d), w, b, t, c, r, FRONT, min(t * 0.22, r * 0.24, 0.05))


def disk(p, x, h, d, r, t, c):
    p.disc((x, h, d), r, t, c, FRONT, 10 if r < 0.1 else 24, 0 if r < 0.1 else min(0.022, t * 0.21))


def line(p, a, b, r, c):
    p.rod(a, b, r, c, 8)


def coach(body, trim, roof, lamp, tyres, prop, paint, fabric):
    def end(x, h, d, w, b, t, c, r=0.03, p=body):
        (paint if c == jade else p).panel((x, h, d), w, b, t, c, r, SIDE, min(0.025, t * 0.2))

    def spoke(a, b, r=0.026, c=ink):
        line(trim, a, b, r, c)

    # Rounded coach and rolled roof
    end(0, 3.08, 0, 3.54, 4.73, 9.83, cream, 0.66)
    end(0, 1.67, 0, 3.59, 2.08, 9.91, jade, 0.45)
    end(0, 2.52, 0, 3.63, 0.133, 9.97, "31594f")
    end(0, 2.38, 0, 3.62, 0.069, 9.97, gold)
    end(0, 1.01, 0, 3.63, 0.103, 9.97, "345448")
    end(0, 5.14, 0, 3.83, 0.48, 10.05, "395955", 0.236)
    end(0, 5.24, 0, 3.74, 0.48, 10, "97b5a1", 0.237)
    end(0, 5.055, 0, 3.89, 0.065, 10.08, "bcb08e")
    panel(tyres, 0, 0.62, 0, 9.5, 0.29, 3.27, dark, 0.1)
    # Tires, steel hubcaps and wheel arches
    for x in [-3.23, 3.53]:
        for sign in (-1, 1):
            for d, r, t, c in [
                (1.69, 0.787, 0.53, dark),
                (1.952, 0.632, 0.051, ink),
                (1.988, 0.486, 0.062, "c7b886"),
                (2.021, 0.394, 0.062, "476f64"),
                (2.065, 0.248, 0.09, "b9c0a9"),
                (2.115, 0.138, 0.041, cream),
            ]:
                disk(tyres, x, 0.785, sign * d, r, t, c)
            for k in range(6):
                a = k * pi / 3
                disk(trim, x + 0.315 * cos(a), 0.785 + 0.315 * sin(a), sign * 2.069, 0.041, 0.045, ink)
            for j in range(18):
                a = (j + 0.5) * pi / 18
                for r, t, d, col in [
                    (0.87, 0.146, 1.86, "2c4846"),
                    (0.972, 0.145, 1.896, mint),
                    (0.981, 0.041, 1.927, "d1bc88"),
                ]:
                    trim.panel(
                        (x + r * cos(a), 0.79 + r * sin(a), sign * d),
                        r * 0.182,
                        t,
                        0.386,
                        col,
                        plane=(X * sin(a) - Y * cos(a), X * cos(a) + Y * sin(a)),
                    )
    # Bonnet, front grille, lamps and split windscreen
    end(5.25, 1.849, 0, 2.69, 1.91, 1.28, jade, 0.47)
    end(5.29, 2.697, 0, 2.72, 0.309, 1.32, mint, 0.151)
    end(5.924, 1.854, 0, 1.428, 1.515, 0.11, "c3ba99", 0.37)
    end(5.99, 1.854, 0, 1.255, 1.38, 0.069, ink, 0.324)
    for k in range(-5, 6):
        end(6.04, 1.85 + k * 0.112, 0, 1.16 - 0.012 * k * k, 0.044, 0.047, "a4a99a")
    end(5.81, 0.959, 0, 3.49, 0.286, 0.445, "b7b599", 0.132)
    end(-5, 0.951, 0, 3.62, 0.228, 0.287, "aba58c", 0.098)
    for sign in [-1, 1]:
        for x, r, c in [(5.762, 0.41, "345e56"), (5.913, 0.336, "d3bd89"), (6.005, 0.263, light)]:
            (lamp if c == light else prop).disc((x, 1.867, sign * 1.235), r, 0.204, c, SIDE, 20, 0.046)
        for x, w, h, c in [
            (4.927, 1.59, 1.866, brown),
            (4.979, 1.455, 1.711, ink),
            (5.022, 1.376, 1.618, "477586"),
        ]:
            end(x, 3.802, sign * 0.792, w, h, 0.066, c, 0.185)
        end(5.066, 4.34, sign * 0.792, 1.24, 0.329, 0.026, "75959a", 0.108)
        spoke((5.105, 3.025, sign * 1.27), (5.105, 3.495, sign * 0.238), 0.029)
        spoke((4.671, 4.507, sign * 1.695), (5.266, 4.37, sign * 2.12), 0.042)
        spoke((5.266, 4.37, sign * 2.12), (5.266, 3.83, sign * 2.12), 0.034)
        end(5.26, 3.908, sign * 2.12, 0.246, 0.506, 0.135, ink, 0.11)
        end(5.34, 3.908, sign * 2.12, 0.21, 0.462, 0.053, jade, 0.098)
    x = 3.53
    for d, w, h, c in [
        (1.79, 2.357, 1.877, brown),
        (1.84, 2.225, 1.758, ink),
        (1.88, 2.118, 1.633, "416274"),
    ]:
        panel(body, x, 3.802, d, w, h, 0.058, c, 0.174)
    panel(trim, x, 4.329, 1.922, 2.042, 0.38, 0.022, "699498", 0.105)
    panel(trim, 4.049, 3.803, 1.95, 0.07, 1.718, 0.059, "b7ac88")
    for j in range(6):
        panel(
            prop, 2.549 + 0.076 * j, 3.81, 1.963, 0.093, 1.55, 0.047, ["944a32", "ba6743"][j % 2], 0.046
        )
    panel(trim, 2.78, 3.55, 2.003, 0.489, 0.078, 0.048, gold)
    for j in range(3):
        spoke((3.19 + j * 0.22, 4.171, 1.953), (3.489 + j * 0.22, 4.45, 1.953), 0.018, "b3c5b5")
    panel(trim, 3.507, 2.735, 1.831, 1.22, 0.059, 0.088, brown, 0.029)
    for k in range(7):
        panel(trim, 4.622, 1.475 + 0.105 * k, 1.817, 0.414, 0.047, 0.077, "234541", 0.022)
    # Wooden passenger door and low step
    panel(body, 1.423, 2.926, 1.824, 1.485, 4.096, 0.142, ink, 0.179)
    for j in range(7):
        panel(
            prop,
            0.845 + 0.191 * j,
            2.916,
            1.92,
            0.185,
            3.896,
            0.083,
            ["935735", "a2643e", "aa7146"][j % 3],
            0.024,
        )
    for h, b in [(1.39, 0.577), (3.67, 1.878)]:
        for d, w, c in [(1.978, 1.134, "633a2c"), (2.019, 1.027, "344652"), (2.05, 0.945, "60818b")]:
            panel(trim, 1.423, h, d, w, b, 0.044, c, 0.117)
            b -= 0.076
    panel(trim, 1.423, 3.918, 2.098, 1.073, 0.07, 0.053, cream)
    panel(trim, 1.39, 2.25, 2.012, 0.627, 0.33, 0.064, ink, 0.072)

    spoke((1.962, 1.856, 2.13), (1.962, 2.684, 2.13), 0.044, gold)
    for h in [1.856, 2.684]:
        spoke((1.962, h, 1.96), (1.962, h, 2.13), 0.048, gold)
    for i in range(2):
        panel(prop, 1.42, 0.641 - i * 0.294, 2.08 + i * 0.317, 1.58, 0.14, 0.576, brown, 0.054)
    # A pull-down screen on a timber rail
    cx = -2.045
    for d, w, b, c in [
        (1.885, 5.229, 3.343, ink),
        (1.938, 5.134, 3.247, brown),
        (1.988, 5.04, 3.17, "f7e8c0"),
    ]:
        panel(body, cx, 3.01, d + 0.32, w, b, 0.093, c, 0.058)

    for h in [1.423, 4.605]:
        spoke((-4.712, h, 2.429), (0.623, h, 2.429), 0.073, brown)
    for x in [-4.607, 0.517]:
        for h in [1.423, 4.605]:
            spoke((x - 0.094, h, 2.43), (x + 0.094, h, 2.43), 0.087, gold)
    for k in range(2):
        panel(prop, -1.19, 0.937 + 0.177 * k, 1.85, 2.13, 0.137, 0.053, "426c61")

    # Canvas canopy, patched seams and rope ties
    def canvas(i, f):
        t = i / 32
        return Vector(
            (
                -4.86 + 5.62 * t,
                5.051
                - 0.247 * f
                - 0.128 * sin(f * pi)
                - 0.079 * sin(pi * t)
                - 0.046 * sin(4 * pi * t) * f,
                1.716 + 1.123 * f,
            )
        )

    for i in range(32):
        for k in range(6):
            a, b = k / 6, (k + 1) / 6
            col = ["ebebeb", "f5f5f5", "ffffff", "f9f9f9"][i // 8]
            vs = [canvas(i, a), canvas(i + 1, a), canvas(i + 1, b), canvas(i, b)]
            fabric.faces.append(tuple(fabric.point(v, rgb(col)) for v in reversed(vs)))
        a, b = canvas(i, 1), canvas(i + 1, 1)
        for u, v, c in [(0, 0.117, "dfdfdf"), (0.117, 0.15, "efb675")]:
            edge = fabric if u == 0 else trim
            edge.faces.append(
                tuple(edge.point(p, rgb(c)) for p in [a - Y * v, b - Y * v, b - Y * u, a - Y * u])
            )
        if i % 8 == 0:
            for k in range(6):
                spoke(canvas(i, k / 6), canvas(i, (k + 1) / 6), 0.014, "dd8f5a")
    for x in [-4.799, 0.705]:
        spoke((x, 3.72, 1.837), (x, 4.744, 2.81), 0.034)
        spoke((x, 4.75, 2.82), (x, 5.031, 1.736), 0.037)
    # Painted wooden nameboard
    for x in [-3.613, -0.527]:
        spoke((x, 5.102, 2.014), (x, 5.86, 2.014), 0.05)
    for d, w, b, c in [
        (2.047, 4.005, 0.837, brown),
        (2.104, 3.9, 0.734, "c58648"),
        (2.151, 3.783, 0.634, "f2d89c"),
    ]:
        panel(prop, -2.061, 5.609, d, w, b, 0.066, c, 0.093)

    for x in [-3.774, -0.353]:
        disk(trim, x, 5.619, 2.209, 0.055, 0.046, brown)
    # Luggage rack, leather suitcases, tied bedding
    for d in [-1.22, 1.28]:
        for h in [5.626, 6.079]:
            spoke((-4.392, h, d), (3.031, h, d), 0.043, "54423a")
        for j in range(9):
            spoke((-4.39 + 0.924 * j, 5.394, d), (-4.39 + 0.924 * j, 6.092, d), 0.036, "56443f")
    for k in range(13):
        panel(roof, -4.255 + k * 0.587, 5.575, 0, 0.42, 0.104, 2.627, "875432", 0.024)
    for x, h, d, w, b, c in [
        (-3.16, 5.99, 0.45, 1.859, 0.776, "784330"),
        (-1.351, 5.992, 0.369, 1.677, 0.756, "b87a46"),
        (-2.02, 6.595, 0.371, 1.857, 0.46, "835038"),
        (0.34, 6.027, 0.376, 1.444, 0.84, "536e63"),
    ]:
        panel(roof, x, h, d, w, b, 1.438, c, 0.099)
        for side in [-1, 1]:
            panel(trim, x + side * 0.35 * w, h, d, 0.105, b + 0.034, 1.47, "4b3430", 0.017)
            panel(trim, x + side * 0.35 * w, h, d + 0.754, 0.138, 0.101, 0.044, gold, 0.012)
        panel(trim, x, h, d + 0.746, 0.298, 0.067, 0.064, "473232")
    for x, h, r, c in [
        (1.547, 6.025, 0.401, "b78452"),
        (2.429, 6.093, 0.462, "748c8c"),
        (2.014, 6.691, 0.359, "7c9c93"),
    ]:
        disk(roof, x, h, 0.048, r, 2.093, c)
        disk(trim, x, h, 1.103, r * 0.793, 0.046, "d8b780")
        disk(trim, x, h, 1.143, r * 0.632, 0.043, c)
        disk(trim, x, h, 1.173, r * 0.327, 0.037, "c8ad7e")
        for d in [-0.648, 0.69]:
            disk(trim, x, h, d, r + 0.014, 0.094, brown)
    # Low hood lantern, painted fender and roof vents
    for d in [-1, 0, 1]:
        end(4.521, 5.548, d, 0.52, 0.184, 0.58, "647e71", 0.083)
    for x in [0.652, -4.809]:
        spoke((x, 4.733, 2.65), (x, 4.358, 2.65), 0.021)
        for y, r, b, c in [
            (4.43, 0.168, 0.085, ink),
            (4.23, 0.15, 0.32, "ffbf58"),
            (4.032, 0.169, 0.081, ink),
        ]:
            (lamp if c == "ffbf58" else trim).disc((x, y, 2.65), r, b, c, FLAT, 12, 0.026)
        for j in range(4):
            v = X * 0.141 * cos(pi * j / 2) + Z * 0.141 * sin(pi * j / 2)
            spoke(v + Vector((x, 4.043, 2.65)), v + Vector((x, 4.394, 2.65)), 0.014)
    # Rear ladder and brass rail
    for d in [-1.28, -0.41]:
        spoke((-5.108, 0.75, d), (-5.108, 5.76, d), 0.05)
    for j in range(12):
        spoke((-5.108, 1 + j * 0.407, -1.298), (-5.108, 1 + j * 0.407, -0.39), 0.038)
    for x in [-4.612, 0.484]:
        spoke((x, 4.61, 1.72), (x, 4.61, 2.46), 0.052, brown)
    for x in [0.83, 2.01]:
        spoke((x, 0.721, 1.67), (x, 0.269, 2.539), 0.089, ink)


def locate(part):
    part.vertices = [(x - CENTER_X, (y + CENTER_Z) * DEPTH_SCALE, z) for x, y, z in part.vertices]


def screen_uv(x, y, z):
    return 0.5 + (x + CENTER_X - SCREEN_X) / WIDTH, 0.5 + (z - SCREEN_Y) / HEIGHT


def tint_canvas(obj, color):
    tree = obj.active_material.node_tree
    base = tree.nodes.get("Principled BSDF").inputs["Base Color"]
    mix = tree.nodes.new("ShaderNodeMixRGB")
    mix.name = "Canvas tint"
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1
    mix.inputs[2].default_value = rgb(color)
    tree.links.new(base.links[0].from_socket, mix.inputs[1])
    tree.links.new(mix.outputs[0], base)


def build():
    if bpy.data.filepath:
        raise RuntimeError("Use a fresh scene to generate the display")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    collection = bpy.data.collections.new("CodePark Blog")
    preview = bpy.data.collections.new("Station previews")
    for group in (collection, preview):
        bpy.context.scene.collection.children.link(group)
    font = bpy.data.fonts.load(str(ROOT / "resources/garage/FugazOne-Regular.ttf"))
    brush = bpy.data.fonts.load(str(SOURCE.with_name("MaShanZheng-title.ttf")))
    projects = bpy.data.fonts.load(str(SOURCE.with_name("MaShanZheng-projects.ttf")))
    parts = [
        Part("Blog_" + name)
        for name in (
            "Cabinet",
            "Trim",
            "Roof",
            "Lantern",
            "Chassis",
            "Fittings",
            "Paint",
            "Canvas",
        )
    ]
    body, trim, roof, lamp, tyres, prop, paint, fabric = parts
    coach(body, trim, roof, lamp, tyres, prop, paint, fabric)
    screen = Part("Blog_Screen")
    screen.faces.append(
        tuple(
            screen.point(Vector((SCREEN_X + x * WIDTH, SCREEN_Y + h * HEIGHT, 2.385)), rgb("ffffff"))
            for x, h in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5))
        )
    )
    # Keep the original parking clearance while retaining the front silhouette.
    for part in parts + [screen]:
        locate(part)
    for part in parts:
        obj = part.create(collection, emission=1.65 if part is lamp else 0)
        if part is fabric:
            # Keep a neutral vertex wash for the web. Blender uses a tinted material per preview.
            tint_canvas(obj, STATIONS[0][4])
    structure = list(collection.objects)
    for i, (title, caption, poster, enamel, stripe) in enumerate(STATIONS):
        offset = i * 12.6
        if i:
            for obj in structure:
                copy = obj.copy()
                preview.objects.link(copy)
                copy.location.x = offset
                if obj.name == "Blog_Paint":
                    copy.data = obj.data.copy()
                    for slot in copy.data.color_attributes["Enamel"].data:
                        slot.color = rgb(enamel)
                elif obj.name == "Blog_Canvas":
                    copy.material_slots[0].link = "OBJECT"
                    copy.material_slots[0].material = obj.active_material.copy()
                    copy.active_material.node_tree.nodes["Canvas tint"].inputs[2].default_value = rgb(
                        stripe
                    )
        display = screen.create(
            preview if i else collection, image_path=poster, uv_at=screen_uv, emission=0.68
        )
        display.location.x = offset
        if not i:
            display["title"] = title
            display["domain"] = caption
        words = Part("Blog_Name" + str(i))
        words.text(
            title,
            (-2.061, 5.613, 2.218),
            2.36 if i == 1 else 2.847,
            0.432 if i == 2 else 0.491,
            0.035,
            "563025",
            font=brush if not i else projects,
        )
        locate(words)
        name = words.create(collection)
        name.location.x = offset
        name["stationTitle"] = title
        name["enamel"] = enamel
        name["stripe"] = stripe
        foot = Part("Blog_Caption" + str(i))
        foot.text(caption, (-1.201, 1.026, 1.899), 1.787, 0.252, 0.033, cream, font=font)
        foot.text(f"{i + 1:02}", (1.39, 2.25, 2.062), 0.407, 0.234, 0.033, cream, font=font)
        locate(foot)
        foot.create(collection, emission=0.36).location.x = offset
    bpy.context.scene.unit_settings.system = "METRIC"
    for area in bpy.context.screen.areas:
        if area.type != "VIEW_3D":
            continue
        space = area.spaces.active
        space.overlay.show_overlays = False
        space.shading.type = "MATERIAL"
        space.shading.studiolight_background_alpha = 0.25
        space.shading.studiolight_background_blur = 0.87
        space.shading.studiolight_rotate_z = 0.6
        view = space.region_3d
        view.view_location = (12.6, 0, 3.4)
        view.view_rotation = Vector((0, 14, -1.34)).to_track_quat("-Z", "Y")
        view.view_distance = 48
        view.view_perspective = "PERSP"
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE), compress=True)


def bake_details(parts):
    """Bake pigment variation once, without baking a station colour or sunlight."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
        obj.data.uv_layers.new(name="CoachDetail")
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=.0017, margin_method="FRACTION",
                             rotate_method="AXIS_ALIGNED", angle_limit=1.15)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Reserve the lower strip for the hand-painted sky. All panes share the
    # same illustration, with independent coordinates across each windscreen.
    sky = bpy.data.images["Coach | reflected summer sky"]
    w, h = sky.size
    size = 2048
    pad = 8
    bottom = (h + 2 * pad) / size
    atlas = bpy.data.images.new("Coach detail", width=size, height=size, alpha=False)
    atlas.colorspace_settings.name = "Non-Color"
    atlas.generated_color = (.5, .5, .5, 1)
    for obj in parts:
        obj["coachDetail"] = True
        for point in obj.data.uv_layers.active.data:
            point.uv.y = bottom + (1 - bottom) * point.uv.y
        tree = obj.active_material.node_tree
        # The multiply node immediately downstream of the noise ramp contains
        # the paint wash. Neutralise its base, including any station tint.
        ramp = next(n for n in tree.nodes if n.type == "VALTORGB")
        wash = ramp.outputs["Color"].links[0].to_node
        tree.links.remove(wash.inputs[1].links[0])
        wash.inputs[1].default_value = (.5, .5, .5, 1)
        emission = tree.nodes.new("ShaderNodeEmission")
        tree.links.new(wash.outputs[0], emission.inputs["Color"])
        tree.links.new(emission.outputs[0], tree.nodes.get("Material Output").inputs["Surface"])
        target = tree.nodes.new("ShaderNodeTexImage")
        target.image = atlas
        tree.nodes.active = target
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 1
    scene.cycles.use_denoising = False
    if "FINISHED" not in bpy.ops.object.bake(type="EMIT", use_clear=False, margin=3, margin_type="EXTEND"):
        raise RuntimeError("Coach material bake failed")

    # A blue-grey base keeps windows readable if the detail map is unavailable.
    tint = (.26, .42, .54)
    for obj in parts:
        mesh = obj.data
        mask = mesh.attributes["Window mask"].data
        coords = mesh.attributes["Sky coordinates"].data
        uv = mesh.uv_layers.active.data
        enamel = mesh.color_attributes["Enamel"].data
        for loop in mesh.loops:
            i = loop.vertex_index
            if mask[i].value > .5:
                u, v, _ = coords[i].vector
                uv[loop.index].uv = ((pad + u*w)/size, (pad + v*h)/size)
                enamel[i].color = (*tint, 1)
    pixels = np.empty((size, size, 4), dtype=np.float32)
    atlas.pixels.foreach_get(pixels.ravel())
    reflection = np.empty((h, w, 4), dtype=np.float32)
    sky.pixels.foreach_get(reflection.ravel())
    reflection[:, :, :3] *= .5 / np.array(tint)
    pixels[:h + 2*pad, :w + 2*pad] = np.pad(reflection, ((pad, pad), (pad, pad), (0, 0)), mode="edge")
    atlas.pixels.foreach_set(pixels.ravel())
    atlas.filepath_raw = str(GLB.with_name("coach-detail.jpg"))
    atlas.file_format = "JPEG"
    atlas.save(quality=92)


if __name__ == "__main__":
    if not bpy.data.filepath:
        if SOURCE.exists():
            bpy.ops.wm.open_mainfile(filepath=str(SOURCE))
        elif "--export-only" in sys.argv:
            raise FileNotFoundError(SOURCE)
        else:
            build()
    objects = bpy.data.collections["CodePark Blog"].objects
    if "Blog_Joinery" in objects:
        bake_details([objects["Blog_" + key] for key in
                      ("Cabinet", "Trim", "Chassis", "Fittings", "Roof", "Paint", "Canvas")])
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        if obj.name.startswith(("Blog_Name", "Blog_Caption")):
            obj.hide_set(False)
            obj.hide_render = False
            obj.location.x = 0
        obj.select_set(True)
    result = bpy.ops.export_scene.gltf(
        filepath=str(GLB),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_animations=False,
        export_materials="NONE",
        export_texcoords=True,
        export_vertex_color="ACTIVE",
        export_extras=True,
    )
    if "FINISHED" not in result:
        raise RuntimeError("Display export failed")
