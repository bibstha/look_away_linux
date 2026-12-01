# Poses the mannequin from /out/base.blend for each exercise and renders it. Runs inside the container
# that tools/figures/render starts: `-- cycles frames=12 [names]` renders the animation frames.
import bpy, math, sys
from mathutils import Matrix, Vector

rig, body = bpy.data.objects["rig"], bpy.data.objects["body"]
sc = bpy.context.scene
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
FWD = Vector((0, -1, 0))  # The figure faces -Y; the camera looks from its right side.

def upd():
    bpy.context.view_layer.update()

def pb(n):
    return rig.pose.bones[n]

def wmat(n):
    return rig.matrix_world @ pb(n).matrix

def setw(n, m):
    pb(n).matrix = rig.matrix_world.inverted() @ m
    upd()

def rot(n, axis, deg, pivot=None):
    m = wmat(n)
    h = pivot if pivot is not None else m.translation.copy()
    setw(n, Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-h) @ m)

def move(n, d):
    setw(n, Matrix.Translation(Vector(d)) @ wmat(n))

def head(n):
    return wmat(n).translation.copy()

empties = []
def empty(name, m):
    e = bpy.data.objects.new(name, None)
    sc.collection.objects.link(e)
    e.matrix_world = m
    empties.append(e)
    return e

def ik(bone, target, pole=None, pole_angle=-90):
    c = pb(bone).constraints.new("IK")
    c.target = empty(bone + "_t", Matrix.Translation(target))
    c.chain_count = 2
    if pole is not None:
        c.pole_target = empty(bone + "_p", Matrix.Translation(pole))
        c.pole_angle = math.radians(pole_angle)
    return c

def foot_world(bone, m):
    # Holds a foot at a world orientation after the leg IK, so it doesn't follow the shin into the floor.
    c = pb(bone).constraints.new("COPY_ROTATION")
    c.target = empty(bone + "_r", m)

def reset():
    for b in rig.pose.bones:
        for c in list(b.constraints):
            b.constraints.remove(c)
        b.matrix_basis = Matrix()
    for e in empties:
        bpy.data.objects.remove(e, do_unlink=True)
    empties.clear()
    for o in [o for o in sc.objects if o.name.startswith("prop")]:
        bpy.data.objects.remove(o, do_unlink=True)
    upd()

def stand():
    # From MakeHuman's A-pose to arms resting at the sides, elbows soft.
    rot("upperarm_l", Y, 39); rot("upperarm_r", Y, -39)
    rot("lowerarm_l", X, 8); rot("lowerarm_r", X, 8)
    return {s: wmat("foot_" + s) for s in "lr"}

def plant(feet, offsets=None, heel={}):
    offsets = offsets or {}
    for s in "lr":
        m = feet[s].copy()
        d = Vector(offsets.get(s, (0, 0, 0)))
        knee_pole = head("calf_" + s) + FWD * 0.6
        ik("calf_" + s, m.translation + d, knee_pole, -90)
        r = Matrix.Translation(d) @ m
        if s in heel:
            ball = head("ball_" + s) + d
            r = Matrix.Translation(ball) @ Matrix.Rotation(math.radians(heel[s]), 4, X) @ Matrix.Translation(-ball) @ r
        foot_world("foot_" + s, r)

def hands(targets, palms=None):
    for s, t in targets.items():
        side = 1 if s == "l" else -1
        rest = wmat("hand_" + s)
        ik("lowerarm_" + s, Vector(t), head("upperarm_" + s) + Vector((side * 0.3, 0.45, -0.1)), -90)
        if palms:
            # From the hanging hand (fingers down, palm in) to fingers forward and palm down, or fingers up and palm on the wall.
            r = rest.to_3x3().to_4x4()
            if palms == "down":
                r = Matrix.Rotation(math.radians(-90 * side), 4, Y) @ Matrix.Rotation(math.radians(-90), 4, X) @ r
            elif palms == "belly":
                # Fingers toward the middle, palm flat on the front of the body.
                r = Matrix.Rotation(math.radians(-90), 4, X) @ Matrix.Rotation(math.radians(90 * side), 4, Y) @ r
            else:
                r = Matrix.Rotation(math.radians(90 * side), 4, Z) @ Matrix.Rotation(math.radians(180), 4, X) @ r
            c = pb("hand_" + s).constraints.new("COPY_ROTATION")
            c.target = empty("hand_" + s + "_r", Matrix.Translation(Vector(t)) @ r)

CACHE = {}
def meshes():
    return [body] + [o for o in bpy.data.objects if o.name.startswith("garment_")]

SOFT = False

def soft_tint(bones):
    # A per-vertex weight that the Cycles materials blend toward pink, so the highlight has a soft edge.
    want = set(bones)
    for o in meshes():
        gname = {g.index: g.name for g in o.vertex_groups}
        a = o.data.attributes.get("hl") or o.data.attributes.new("hl", "FLOAT", "POINT")
        for v in o.data.vertices:
            s = sum(g.weight for g in v.groups if gname.get(g.group) in want)
            a.data[v.index].value = min(1.0, s * 1.3)

def tint(bones):
    if SOFT:
        return soft_tint(bones)
    # Faces moved mostly by the named bones turn pink, on the body and on whatever garment covers it.
    want = set(bones)
    bone_names = {b.name for b in rig.data.bones}
    for o in meshes():
        mesh = o.data
        if o.name not in CACHE:
            gname = {g.index: g.name for g in o.vertex_groups}
            dom = []
            for v in mesh.vertices:
                best, w = "", 0
                for g in v.groups:
                    n = gname.get(g.group, "")
                    if n in bone_names and g.weight > w:
                        best, w = n, g.weight
                dom.append(best)
            fb = []
            for poly in mesh.polygons:
                ns = [dom[i] for i in poly.vertices]
                fb.append(max(set(ns), key=ns.count))
            hl = next(i for i, m in enumerate(mesh.materials) if m and m.name.startswith("hl"))
            CACHE[o.name] = (fb, [poly.material_index for poly in mesh.polygons], hl)
        fb, orig, hl = CACHE[o.name]
        for poly in mesh.polygons:
            poly.material_index = hl if fb[poly.index] in want else orig[poly.index]

def prop(name, size, loc):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = "prop_" + name
    o.scale = size
    m = bpy.data.materials.get("prop") or bpy.data.materials.new("prop")
    m.diffuse_color = (0.20, 0.19, 0.28, 1)
    o.data.materials.append(m)
    return o

def desk(front_y=-0.42, height=0.74):
    prop("top", (0.9, 0.7, 0.03), (0, front_y - 0.35, height))
    prop("leg", (0.04, 0.04, height), (0, front_y - 0.66, height / 2))

def wall(y=-0.52):
    prop("wall", (1.2, 0.04, 2.2), (0, y - 0.02, 1.1))

def floor():
    o = prop("floor", (1.6, 2.4, 0.004), (0, -0.2, -0.002))
    if SOFT:
        o.is_shadow_catcher = True  # Only the contact shadow shows, on a transparent background.

def camera(centre_y=-0.1, centre_z=0.86, scale=2.0):
    cam = sc.camera
    cam.location = (-10, centre_y, centre_z)
    cam.rotation_euler = (math.radians(90), 0, math.radians(-90))
    cam.data.ortho_scale = scale

def render(path):
    upd()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)

def setup():
    sc.render.engine = "BLENDER_WORKBENCH"
    s = sc.display.shading
    s.light = "STUDIO"
    s.color_type = "TEXTURE"
    s.show_object_outline = True
    s.object_outline_color = (0.06, 0.05, 0.1)
    s.show_cavity = True
    s.cavity_type = "BOTH"
    s.show_shadows = True
    s.shadow_intensity = 0.35
    sc.display.shadow_focus = 0.6
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = 900, 1000
    if sc.camera is None:
        cam = bpy.data.cameras.new("cam"); cam.type = "ORTHO"
        o = bpy.data.objects.new("cam", cam); sc.collection.objects.link(o); sc.camera = o

def soft_side(bones, xside):
    # Like soft_tint, but only on one side of the body (xside -1: the figure's right).
    want = set(bones)
    for o in meshes():
        gname = {g.index: g.name for g in o.vertex_groups}
        a = o.data.attributes.get("hl") or o.data.attributes.new("hl", "FLOAT", "POINT")
        for v in o.data.vertices:
            s = sum(g.weight for g in v.groups if gname.get(g.group) in want)
            x = (o.matrix_world @ v.co).x * xside
            a.data[v.index].value = min(1.0, s * 1.3) * max(0.0, min(1.0, (x - 0.02) / 0.08))

def soft_mask(bones, mask, k=1.0, keep=False):
    # A soft highlight on the named bones' skin where mask(rest position) is above 0, scaled by k so it can fade in.
    want = set(bones)
    for o in meshes():
        gname = {g.index: g.name for g in o.vertex_groups}
        a = o.data.attributes.get("hl") or o.data.attributes.new("hl", "FLOAT", "POINT")
        for v in o.data.vertices:
            w = sum(g.weight for g in v.groups if gname.get(g.group) in want)
            val = min(1.0, w * 1.3) * max(0.0, min(1.0, mask(o.matrix_world @ v.co))) * k
            a.data[v.index].value = max(val, a.data[v.index].value) if keep else val

def ramp(x, a, b):
    return max(0.0, min(1.0, (x - a) / (b - a)))

CORE = ["pelvis", "spine_01", "spine_02"]
def belly(k, low=0.86, high=1.12, bones=CORE, keep=False):
    # The front of the trunk, between the hips and the lower ribs: the deep abdominals.
    soft_mask(bones, lambda c: ramp(-c.y, 0.02, 0.07) * ramp(c.z, low, low + 0.03) * ramp(-c.z, -high, -high + 0.04), k, keep)

def glutes(k):
    soft_mask(["pelvis", "thigh_l", "thigh_r"], lambda c: ramp(c.y, 0.0, 0.05) * ramp(c.z, 0.72, 0.78) * ramp(-c.z, -1.0, -0.96), k)

def flex(s, deg):
    # Turns a foot about its ankle after it is planted (toes up for positive degrees).
    c = pb("foot_" + s).constraints[-1]
    e = c.target
    ank = e.matrix_world.translation.copy()
    e.matrix_world = Matrix.Translation(ank) @ Matrix.Rotation(math.radians(-deg), 4, X) @ Matrix.Translation(-ank) @ e.matrix_world

def front_camera(centre_z=0.86, scale=2.0):
    cam = sc.camera
    cam.location = (0, -10, centre_z)
    cam.rotation_euler = (math.radians(90), 0, 0)
    cam.data.ortho_scale = scale

# Each exercise poses for f from 0 (start) to 1 (the hold), and sets its tint and camera.
def tilt(f):
    feet = stand(); floor()
    rot("pelvis", X, -13 * f); rot("spine_01", X, 9 * f)
    move("pelvis", (0, -0.015 * f, -0.025 * f))
    hip = {s: head("thigh_" + s) for s in "lr"}
    hands({s: hip[s] + Vector(((0.13 if s == "l" else -0.13), 0.0, 0.07)) for s in "lr"})
    plant(feet); tint(["pelvis"]); camera()
    if SOFT:
        belly(0.3 + 0.7 * f, keep=True)

def chin(f):
    feet = stand(); floor()
    rot("neck_01", X, -24 * f); rot("head", X, 25 * f)
    plant(feet); tint(["neck_01"]); camera(centre_y=0.0, centre_z=1.36, scale=0.95)

def hip(f):
    # Sunk a little into the lunge and leaning in, so the palms reach the desk at the start and the hold.
    feet = stand(); floor(); desk(front_y=-0.27)
    move("pelvis", (0, -0.06 * f, -(0.12 + 0.10 * f)))
    rot("pelvis", X, -7 * f); rot("spine_01", X, 12 + 5 * f); rot("spine_02", X, 4)
    plant(feet, {"l": (0, -0.34, 0), "r": (0, 0.42, 0.0)}, heel={"r": -34})
    hands({"l": (0.19, -0.30, 0.785), "r": (-0.19, -0.30, 0.785)}, palms="down")
    tint(["thigh_r"]); camera(centre_y=-0.25, centre_z=0.85, scale=2.0)

def heel(f):
    # Palms on a wall at shoulder height: a desk is too low to reach while standing on the toes.
    feet = stand(); floor(); wall()
    lift = 0.07 * f
    move("pelvis", (0, 0, lift))
    rot("spine_01", X, 5)
    plant(feet, {"l": (0, 0, lift), "r": (0, 0, lift)}, heel={"l": -34 * f, "r": -34 * f})
    hands({"l": (0.2, -0.49, 1.30), "r": (-0.2, -0.49, 1.30)}, palms="wall")
    tint(["calf_l", "calf_r"]); camera(centre_y=-0.2, centre_z=0.85, scale=2.0)

def side(f):
    feet = stand(); floor()
    rest_l = head("hand_l")
    for b, d in [("spine_01", 6), ("spine_02", 8), ("spine_03", 7), ("neck_01", 3)]:
        rot(b, Y, d * f)
    hands({"l": rest_l + Vector((0.03 * f, 0, -0.17 * f))})
    plant(feet)
    if SOFT:
        soft_side(["spine_01", "spine_02", "spine_03", "clavicle_r"], -1)
    front_camera()

def rolls(f):
    feet = stand(); floor()
    ph = 2 * math.pi * f
    up = 22 * math.sin(ph) if math.sin(ph) > 0 else 4 * math.sin(ph)
    back = 15 * (1 - math.cos(ph)) / 2
    rot("clavicle_l", Y, -up); rot("clavicle_r", Y, up)
    rot("clavicle_l", Z, back); rot("clavicle_r", Z, -back)
    plant(feet); tint(["clavicle_l", "clavicle_r"]); camera(centre_y=0.0, centre_z=1.22, scale=1.25)

def ham(f):
    feet = stand(); floor()
    prop("step", (0.42, 0.32, 0.17), (0, -0.62, 0.085))
    move("pelvis", (0, 0.06 * f, -0.03))
    rot("pelvis", X, 26 * f); rot("spine_01", X, -4 * f)
    plant(feet, {"r": (0, -0.50, 0.17), "l": (0, 0.04, 0)})
    flex("r", 18)
    upd()
    kn = head("calf_r"); hp = head("thigh_r")
    t = hp.lerp(kn, 0.55 + 0.35 * f)
    hands({"l": t + Vector((0.09, -0.05, 0.02)), "r": t + Vector((-0.09, -0.05, 0.02))})
    tint(["thigh_r"]); camera(centre_y=-0.25, centre_z=0.85, scale=2.0)

def march(f):
    feet = stand(); floor()
    rot("upperarm_l", X, -22 * f); rot("lowerarm_l", X, -18 * f)
    rot("upperarm_r", X, 16 * f)
    plant(feet, {"r": (0, -0.14 * f, 0.30 * f)})
    flex("r", -10 * f)
    tint(["thigh_r"]); camera()

def hips_hands():
    hip = {s: head("thigh_" + s) for s in "lr"}
    hands({s: hip[s] + Vector(((0.13 if s == "l" else -0.13), 0.0, 0.07)) for s in "lr"})

def drawin(f):
    # Hands on the lower belly; nothing moves but the highlight, which comes on as the belly draws in.
    feet = stand(); floor()
    hands({"l": (0.11, -0.17, 0.97), "r": (-0.11, -0.17, 0.97)}, palms="belly")
    plant(feet); belly(0.25 + 0.75 * f); camera()

def exhale(f):
    # Hands on the lower ribs, which drop a little as the breath goes out.
    feet = stand(); floor()
    rot("spine_02", X, 3 * f); rot("spine_03", X, 3 * f)
    hands({"l": (0.12, -0.15, 1.12), "r": (-0.12, -0.15, 1.12)}, palms="belly")
    plant(feet); belly(0.25 + 0.75 * f, low=0.98, high=1.24, bones=["spine_01", "spine_02", "spine_03"]); camera()

def squeeze(f):
    feet = stand(); floor()
    rot("pelvis", X, -4 * f); rot("spine_01", X, 3 * f)
    plant(feet); glutes(0.2 + 0.8 * f); camera()

def floorlift(f):
    # The pelvic floor itself isn't drawn; the lower belly lights up with it.
    feet = stand(); floor()
    hips_hands()
    plant(feet); belly(0.2 + 0.8 * f, low=0.86, high=0.99); camera()

def oneleg(f):
    feet = stand(); floor()
    hips_hands()
    plant(feet, {"r": (0, 0.12 * f, 0.17 * f)})
    belly(1.0); front_camera()

def kneelift(f):
    feet = stand(); floor()
    hips_hands()
    plant(feet, {"r": (0, -0.16 * f, 0.34 * f)})
    flex("r", -10 * f)
    belly(0.5 + 0.5 * f); camera()

WALL_BACK = 0.135
def back_to_wall(feet_forward=0.1, drop=0.04):
    # Back against a wall behind, heels a little forward and knees soft.
    feet = stand(); floor()
    prop("wall", (1.2, 0.04, 2.2), (0, WALL_BACK + 0.02, 1.1))
    move("pelvis", (0, 0.025, -drop))
    return feet, {"l": (0, -feet_forward, 0), "r": (0, -feet_forward, 0)}

def wallback(f):
    feet, off = back_to_wall()
    rot("pelvis", X, -10 * f); rot("spine_01", X, 7 * f)
    move("pelvis", (0, 0.012 * f, -0.012 * f))
    plant(feet, off); belly(0.3 + 0.7 * f); camera(centre_y=0.0)

def wallbug(f):
    feet, off = back_to_wall()
    rot("pelvis", X, -10); rot("spine_01", X, 7)
    move("pelvis", (0, 0.012, -0.012))
    hands({"l": (0.18, -0.42, 1.25), "r": (-0.18, -0.42, 1.25)})
    off["r"] = (0, -0.1 - 0.16 * f, 0.30 * f)
    plant(feet, off); flex("r", -10 * f); belly(1.0); camera(centre_y=0.0)

def wallsit(f):
    feet, off = back_to_wall(feet_forward=0.1 + 0.2 * f, drop=0.04 + 0.13 * f)
    rot("pelvis", X, -6); rot("spine_01", X, 4)
    plant(feet, off); belly(1.0); camera(centre_y=-0.05)

def squat(f):
    feet = stand(); floor()
    move("pelvis", (0, 0.07 * f, -0.12 * f))
    rot("pelvis", X, 14 * f); rot("spine_01", X, 6 * f)
    hands({"l": (0.17, -0.42, 1.12 - 0.06 * f), "r": (-0.17, -0.42, 1.12 - 0.06 * f)})
    plant(feet); glutes(0.4 + 0.6 * f); camera()

def wallplank(f):
    # The whole body leans from the ankles onto hands on a wall at chest height.
    feet = stand(); floor()
    ank = head("foot_l"); ank.x = 0
    a = 18 + 5 * f
    rot("Root", X, a, pivot=ank)
    wy = -0.94
    prop("wall", (1.2, 0.04, 2.2), (0, wy - 0.02, 1.1))
    hands({"l": (0.2, wy + 0.01, 1.18), "r": (-0.2, wy + 0.01, 1.18)}, palms="wall")
    plant(feet); belly(0.3 + 0.7 * f); camera(centre_y=-0.4, scale=2.1)

def suitcase(f):
    # A bag in the right hand; the left side of the trunk works to keep it upright.
    feet = stand(); floor()
    h = head("hand_r")
    prop("handle", (0.02, 0.10, 0.10), (h.x - 0.01, h.y - 0.01, h.z - 0.17))
    prop("bag", (0.09, 0.36, 0.26), (h.x - 0.01, h.y - 0.01, h.z - 0.33))
    plant(feet)
    if SOFT:
        soft_side(["spine_01", "spine_02", "spine_03", "pelvis"], 1)
        o_k = 0.3 + 0.7 * f
        for o in meshes():
            a = o.data.attributes["hl"]
            for d in a.data:
                d.value *= o_k
    front_camera()

LOOPS = {"tilt": "pingpong", "chin": "pingpong", "hip": "pingpong", "heel": "pingpong", "side": "pingpong",
         "rolls": "cycle", "ham": "pingpong", "march": "pingpong",
         "drawin": "pingpong", "exhale": "pingpong", "squeeze": "pingpong", "floorlift": "pingpong",
         "oneleg": "pingpong", "kneelift": "pingpong", "wallback": "pingpong", "wallbug": "pingpong",
         "wallsit": "pingpong", "squat": "pingpong", "wallplank": "pingpong", "suitcase": "pingpong"}

PINK = (1.0, 0.30, 0.52, 1)

def blend_pink(m):
    nt = m.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None or "hl_mix" in nt.nodes:
        return
    base = bsdf.inputs["Base Color"]
    mix = nt.nodes.new("ShaderNodeMix"); mix.name = "hl_mix"; mix.data_type = "RGBA"
    a = next(s for s in mix.inputs if s.name == "A" and s.type == "RGBA")
    b = next(s for s in mix.inputs if s.name == "B" and s.type == "RGBA")
    out = next(s for s in mix.outputs if s.type == "RGBA")
    if base.links:
        nt.links.new(base.links[0].from_socket, a)
    else:
        a.default_value = base.default_value[:]
    b.default_value = PINK
    attr = nt.nodes.new("ShaderNodeAttribute"); attr.attribute_name = "hl"; attr.attribute_type = "GEOMETRY"
    nt.links.new(attr.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(out, base)

def cycles():
    global SOFT
    SOFT = True
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 256
    sc.cycles.use_denoising = False
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.view_settings.exposure = -0.55
    for name, rgb in [("skin", (0.62, 0.60, 0.72)), ("hl", (1.0, 0.33, 0.55)), ("prop", (0.20, 0.19, 0.28))]:
        m = bpy.data.materials.get(name)
        if m is None:
            continue
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (*rgb, 1)
        bsdf.inputs["Roughness"].default_value = 0.55
    for o in meshes():
        for m in o.data.materials:
            if m and m.use_nodes and not m.name.startswith("hl"):
                blend_pink(m)
    world = sc.world or bpy.data.worlds.new("w"); sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.55, 0.55, 0.65, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.3
    for name, loc, energy, size in [("key", (-3.2, -2.6, 3.0), 320, 3.5), ("fill", (-3.0, 2.2, 1.2), 90, 3.0), ("rim", (2.5, 2.5, 2.6), 220, 2.0)]:
        L = bpy.data.lights.new(name, "AREA"); L.energy = energy; L.size = size
        o = bpy.data.objects.new(name, L); sc.collection.objects.link(o); o.location = loc
        d = Vector((0, 0, 0.9)) - Vector(loc); o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

def plain_shirt():
    img = bpy.data.images.load("/out/shirt_diffuse.png")
    for m in bpy.data.materials:
        if m.use_nodes:
            for n in m.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image and "casualsuit06_diffuse" in n.image.name:
                    n.image = img

setup()
plain_shirt()
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if "cycles" in args:
    cycles(); args.remove("cycles")
if args and args[0].startswith("samples="):
    sc.cycles.samples = int(args.pop(0).split("=")[1])
frames = 0
if args and args[0].startswith("frames="):
    frames = int(args.pop(0).split("=")[1])
sc.render.resolution_x, sc.render.resolution_y = 720, 800
import os
os.makedirs("/out/seq", exist_ok=True)
for n in args or list(LOOPS):
    if frames:
        cyc = LOOPS[n] == "cycle"
        count = frames + 4 if cyc else frames
        for i in range(count):
            f = i / count if cyc else (1 - math.cos(math.pi * i / (count - 1))) / 2
            reset(); globals()[n](f); render(f"/out/seq/{n}_{i:02d}.png")
    else:
        for tag, f in (("rest", 0.0), ("hold", 1.0) if LOOPS[n] != "cycle" else ("hold", 0.25)):
            reset(); globals()[n](f); render(f"/out/{n}_{tag}.png")
print("POSED", args)
