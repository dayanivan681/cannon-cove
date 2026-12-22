"""Kraken, sea fort and treasure chest. Usage: python extras.py OUT_DIR -> extras.glb + chest_##.png"""
import math, os, random, sys
import bpy, bmesh
from mathutils import Matrix, Vector, noise

OUT = sys.argv[-1]
os.makedirs(OUT, exist_ok=True)
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def lin(h):
    return tuple(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)))


def mat(name, col, rough=.75, metal=0.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(col), 1)
    b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value = rough, metal
    if glow:
        b.inputs['Emission Color'].default_value = (*lin(col), 1)
        b.inputs['Emission Strength'].default_value = glow
    return m


class Part:
    def __init__(self, name, *mats):
        self.name, self.mats, self.bm = name, mats, bmesh.new()

    def put(self, verts, m, mi):
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = mi

    def box(self, c, s, mi=0, rz=0.0, rx=0.0):
        v = bmesh.ops.create_cube(self.bm, size=1)['verts']
        self.put(v, Matrix.Translation(c) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Diagonal((*s, 1)), mi)

    def cyl(self, c, r1, r2, h, mi=0, seg=12, rot=None):
        v = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=h)['verts']
        self.put(v, Matrix.Translation(c) @ (rot or Matrix.Identity(4)), mi)

    def ball(self, c, s, mi=0, u=10, v=7, rz=0.0):
        vs = bmesh.ops.create_uvsphere(self.bm, u_segments=u, v_segments=v, radius=1)['verts']
        self.put(vs, Matrix.Translation(c) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Diagonal((*s, 1)), mi)

    def rock(self, c, s, mi=0, sub=3, amp=.28):
        vs = bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=1)['verts']
        for v in vs:
            v.co *= 1 + noise.noise(v.co * 2.3 + Vector(c)) * amp * 2
        self.put(vs, Matrix.Translation(c) @ Matrix.Diagonal((*s, 1)), mi)

    def done(self):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        o = bpy.data.objects.new(self.name, me)
        sc.collection.objects.link(o)
        return o


# ---------------------------------------------------------------- kraken: one arm (suckers face +X) and a head
skin, sucker, belly = mat('kskin', '7a2347', .42), mat('ksucker', 'f0a5a0', .5), mat('kbelly', 'b4546a', .45)
eye, pupil = mat('keye', 'ffd23a', .3, glow=2.6), mat('kpupil', '0c0508', .4)
arm = Part('tentacle', skin, sucker, belly)
L, N, K = 2.5, 30, 14
curl = lambda t: max(0, t - .66) / .34
centre = lambda t: Vector((curl(t) ** 2 * .42, 0, t * L - curl(t) ** 2 * .16))
radius = lambda t: (.25 * (1 - t) ** .85 + .026) * (1 + .05 * math.sin(t * 75))
rings = [[arm.bm.verts.new(centre(i / N) + Vector((math.cos(a), math.sin(a), 0)) * radius(i / N)) for a in (j / K * math.tau for j in range(K))] for i in range(N + 1)]
for i in range(N):
    for j in range(K):
        f = arm.bm.faces.new((rings[i][j], rings[i][(j + 1) % K], rings[i + 1][(j + 1) % K], rings[i + 1][j]))
        f.material_index = 2 if math.cos((j + .5) / K * math.tau) > .6 else 0
arm.bm.faces.new(rings[N])
for i in range(3, 27):
    t = i / 29
    for side in (-1, 1):
        a, r = side * .34, radius(t)
        arm.ball(centre(t + side * .008) + Vector((math.cos(a), math.sin(a), 0)) * r * .97, (r * .2, r * .36, r * .36), 1, 8, 5, a)
arm = arm.done()
head = Part('head', skin, eye, pupil, belly)
vs = bmesh.ops.create_uvsphere(head.bm, u_segments=28, v_segments=20, radius=1)['verts']
for v in vs:
    back = max(0, -v.co.x) * max(0, v.co.z)
    v.co *= 1 + noise.noise(v.co * 3.1) * .12
    v.co.z += back * .55
    v.co.x -= back * .45
head.put(vs, Matrix.Translation((0, 0, .6)) @ Matrix.Diagonal((.72, .7, .9, 1)), 0)
for s in (-1, 1):
    head.ball((.6, s * .29, .66), (.13, .17, .15), 1, 14, 10)
    head.ball((.72, s * .29, .66), (.03, .035, .12), 2)
    head.ball((.6, s * .3, .84), (.17, .24, .08), 0, 12, 8)
for i in range(16):
    a, z = random.uniform(1.2, 5.1), random.uniform(.7, 1.25)
    r = math.sqrt(max(0, 1 - ((z - .6) / .9) ** 2))
    head.ball((math.cos(a) * r * .72, math.sin(a) * r * .7, z), (.06, .06, .06), 3, 8, 5)
head = head.done()

# ---------------------------------------------------------------- sea fort (front faces -Y)
fort = Part('fort', mat('rock', '5e5048', .9), mat('stone', 'b3a48d', .85), mat('stonedk', '807362', .9), mat('roof', '9a3129', .6),
            mat('wood', '6d4526', .8), mat('iron', '23252c', .45, .6), mat('glow', 'ffcf6b', .4, glow=2.2), mat('flag', 'c8242f', .7), mat('leaf', '3f8540', .7))
fort.rock((0, 0, .02), (2.1, 1.55, .42), 0)
fort.rock((2.0, -.55, -.05), (.6, .5, .34), 0, 2)
fort.rock((-2.0, .5, -.05), (.55, .6, .4), 0, 2)
corners = [Vector((math.cos(i / 6 * math.tau) * 1.42, math.sin(i / 6 * math.tau) * 1.05, .34)) for i in range(6)]
for i, a in enumerate(corners):
    b = corners[(i + 1) % 6]
    d, mid = b - a, (a + b) / 2
    ang = math.atan2(d.y, d.x)
    fort.box((mid.x, mid.y, .58), (d.length + .08, .17, .52), 1, ang)
    for k in range(4):
        p = a.lerp(b, (k + .5) / 4)
        fort.box((p.x, p.y, .9), (d.length / 8, .2, .14), 2, ang)
    fort.cyl((a.x, a.y, .66), .16, .15, .72, 2, 10)
    fort.cyl((a.x, a.y, 1.07), .2, .2, .1, 1, 10)
for (x, y, r, h) in ((-.4, .22, .46, 1.5), (.72, .05, .3, 1.02)):
    top = .34 + h
    fort.cyl((x, y, .34 + h / 2), r * 1.06, r, h, 1, 16)
    fort.cyl((x, y, top + .07), r * 1.2, r * 1.2, .14, 2, 16)
    for k in range(8):
        a = k / 8 * math.tau
        fort.box((x + math.cos(a) * r * 1.08, y + math.sin(a) * r * 1.08, top + .2), (.12, .12, .13), 1, a)
    fort.cyl((x, y, top + .14 + r * .65), r * .98, .02, r * 1.3, 3, 16)
    for z in (.62, .86):
        fort.box((x, y - r * 1.01, .34 + h * z), (.09, .05, .15), 6)
    fort.cyl((x, y, top + .14 + r * 1.3 + .2), .018, .018, .55, 4, 6)
    fz = top + .14 + r * 1.3 + .38
    fort.box((x + .16, y, fz), (.3, .012, .19), 7, .06)
    fort.box((x + .42, y + .02, fz - .02), (.22, .012, .14), 7, -.14)
fort.box((.02, -1.0, .56), (.34, .1, .44), 4)
fort.cyl((.02, -1.0, .78), .17, .17, .1, 4, 14, Matrix.Rotation(math.pi / 2, 4, 'X'))
for x in (-.55, .55):
    fort.cyl((x, -1.02, .93), .085, .065, .52, 5, 10, Matrix.Rotation(math.radians(96), 4, 'X'))
    fort.box((x, -.86, .86), (.2, .22, .08), 4)
    fort.box((x, -1.09, .66), (.07, .05, .1), 6)
for i in range(7):
    fort.box((.05, -1.38 - i * .13, .2), (.5, .11, .05), 4, random.uniform(-.05, .05))
for y in (-1.45, -2.1):
    for x in (-.2, .3):
        fort.cyl((x, y, .08), .035, .035, .42, 4, 6)
for (px, py, hh) in ((-1.62, -.42, 1.05), (1.55, .55, .85)):
    for k in range(6):
        fort.cyl((px + (k / 6) ** 2 * .22, py, .3 + k * hh / 6), .065 - k * .005, .06 - k * .005, hh / 6 + .03, 4, 8)
    tip = Vector((px + .2, py, .3 + hh - .06))
    for k in range(7):
        a = k / 7 * math.tau
        d = Vector((math.cos(a), math.sin(a), 0))
        fort.ball(tip + d * .26 + Vector((0, 0, -.03)), (.3, .08, .03), 8, 10, 6, a)
fort = fort.done()

bpy.ops.object.select_all(action='DESELECT')
for o in (arm, head, fort):
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'extras.glb'), export_format='GLB', use_selection=True)
for o in (arm, head, fort):
    bpy.data.objects.remove(o)

# ---------------------------------------------------------------- treasure chest, rendered opening for the victory card
wood, gold, dark = mat('cwood', '7a4724', .55), mat('cgold', 'f4bc3c', .24, .95), mat('cdark', '25130a', .9)
gems = [mat('g%d' % i, c, .12, .2, .35) for i, c in enumerate(('e0263f', '1fbf6b', '2f7fe8', 'b14ae0'))]
body = Part('body', wood, gold, dark)
body.box((0, 0, .26), (1.6, 1.0, .52), 0)
body.box((0, 0, .525), (1.5, .9, .02), 2)
for y in (-.47, .47):
    body.box((0, y, .58), (1.6, .07, .14), 0)
    body.box((0, y, .655), (1.63, .09, .03), 1)
for x in (-.765, .765):
    body.box((x, 0, .58), (.07, .9, .14), 0)
    body.box((x, 0, .655), (.09, .9, .03), 1)
for x in (-.8, -.45, .45, .8):
    body.box((x, 0, .33), (.09, 1.035, .66), 1)
body.box((0, -.515, .5), (.24, .04, .26), 1)
body.box((0, -.54, .47), (.045, .02, .09), 2)
body.done()
lid = Part('lid', wood, gold, dark)
seg = 16
for (x0, x1, r, mi) in [(-.8, .8, .5, 0)] + [(x - .045, x + .045, .53, 1) for x in (-.76, -.45, .45, .76)]:
    a = [lid.bm.verts.new((x0, -.5 - math.cos(i / seg * math.pi) * r, math.sin(i / seg * math.pi) * r * .8)) for i in range(seg + 1)]
    b = [lid.bm.verts.new((x1, v.co.y, v.co.z)) for v in a]
    for i in range(seg):
        lid.bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])).material_index = mi
    for cap in (a, b[::-1]):
        lid.bm.faces.new(cap).material_index = mi
bmesh.ops.recalc_face_normals(lid.bm, faces=lid.bm.faces[:])
lid = lid.done()
lid.location = (0, .5, .67)
loot = Part('loot', gold, *gems)
for i in range(330):
    x, y = random.uniform(-.68, .68), random.uniform(-.4, .4)
    h = .2 * (1 - (x / .8) ** 2) * (1 - (y / .52) ** 2)
    rot = Matrix.Rotation(random.uniform(-.5, .5), 4, 'X') @ Matrix.Rotation(random.uniform(-.5, .5), 4, 'Y')
    loot.cyl((x, y, .545 + h * random.random() ** .35), .085, .085, .022, 0, 16, rot)
for i in range(46):
    a, d = random.uniform(math.pi * 1.02, math.pi * 1.98), random.uniform(0, .42)
    x, y = math.cos(a) * (.95 + d), math.sin(a) * (.68 + d)
    loot.cyl((x, y, .015 + random.random() * .03), .085, .085, .022, 0, 16, Matrix.Rotation(random.uniform(-.25, .25), 4, 'X'))
for i in range(11):
    v = bmesh.ops.create_icosphere(loot.bm, subdivisions=1, radius=random.uniform(.06, .09))['verts']
    loot.put(v, Matrix.Translation((random.uniform(-.55, .55), random.uniform(-.34, .12), random.uniform(.7, .76))), 1 + i % 4)
loot.done()

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
cam.location, cam.data.lens = Vector((1.75, -4.1, 2.75)), 60
cam.rotation_euler = (Vector((0, 0, .72)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.camera = cam


def light(kind, energy, color, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(kind, bpy.data.lights.new(kind, kind))
    o.data.energy, o.data.color, o.location, o.rotation_euler = energy, color, loc, rot
    sc.collection.objects.link(o)
    return o


light('SUN', 3.2, (1, .85, .66), rot=(math.radians(48), 0, math.radians(32)))
light('AREA', 30, (.55, .7, 1), (-2.2, -1.6, 1.8), (math.radians(65), 0, math.radians(-54)))
glint = light('POINT', 0, (1, .72, .25), (0, .05, 1.05))
sc.world = bpy.data.worlds.new('w')
sc.world.use_nodes = True
bg = sc.world.node_tree.nodes['Background']
bg.inputs[0].default_value, bg.inputs[1].default_value = (.5, .42, .55, 1), .75
sc.render.engine, sc.cycles.samples = 'CYCLES', 24
sc.cycles.use_denoising = True
sc.render.film_transparent = True
sc.render.resolution_x, sc.render.resolution_y = 420, 336
F = 18
for i in range(F):
    k = i / (F - 1)
    e = 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2
    lid.rotation_euler.x = -1.85 * e
    glint.data.energy = 16 * max(0, e)
    sc.render.filepath = os.path.join(OUT, f'chest_{i:02d}.png')
    bpy.ops.render.render(write_still=True)
