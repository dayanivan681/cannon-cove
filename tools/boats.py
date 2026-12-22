"""Cove Fleet: a galleon, a sloop and a rowboat on a living ocean, modelled and animated with Blender's Python API.

  python boats.py build  cove_fleet.blend
  python boats.py still  cove_fleet.blend FRAME out.png [scale] [samples]
  python boats.py frames cove_fleet.blend FIRST LAST outdir [scale] [samples]
"""
import sys, os, math, random, time
import numpy as np
import bpy, bmesh
from mathutils import Vector, Euler
from mathutils.bvhtree import BVHTree

FPS, END, SHOT_B, SHOT_C = 24, 192, 103, 148
TAU = math.tau
ROW_X, ROW_Y, ROW_V = 2.6, -8.8, 0.45


# ------------------------------------------------------------------ render
def render(a):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(a[1]))
    sc = bpy.context.scene
    if a[0] == 'still':
        frames, out, rest = [int(a[2])], a[3], a[4:]
    else:
        frames, out, rest = range(int(a[2]), int(a[3]) + 1), a[4], a[5:]
    if rest:
        sc.render.resolution_percentage = int(float(rest[0]) * 100)
    if len(rest) > 1:
        sc.cycles.samples = int(rest[1])
    for f in frames:
        path = out if a[0] == 'still' else os.path.join(out, f'f{f:04d}.png')
        if a[0] == 'frames' and os.path.exists(path):
            continue
        sc.frame_set(f)
        sc.render.filepath = os.path.abspath(path)
        t = time.time()
        bpy.ops.render.render(write_still=True)
        print('FRAME', f, round(time.time() - t, 1), flush=True)


if __name__ == '__main__' and sys.argv[1] != 'build':
    render(sys.argv[1:])
    sys.exit(0)

random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
SC = bpy.context.scene
SC.frame_start, SC.frame_end, SC.render.fps = 1, END, FPS


# ------------------------------------------------------------------ geometry helpers
def link(o, parent=None):
    SC.collection.objects.link(o)
    if parent:
        o.parent = parent
    return o


def empty(name, loc=(0, 0, 0), parent=None, rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    o.location, o.rotation_euler = loc, rot
    return link(o, parent)


def smooth_all(me, flags=None):
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), dtype=bool) if flags is None else np.array(flags, dtype=bool))


def mesh(name, V, F, mat=None, smooth=False, parent=None, uv=None, mats=None, fm=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in V], [], F)
    me.update()
    for m in (mats or ([mat] if mat else [])):
        me.materials.append(m)
    if fm is not None:
        me.polygons.foreach_set('material_index', np.array(fm, dtype=np.int32))
    if smooth:
        smooth_all(me)
    if uv is not None:
        layer = me.uv_layers.new(name='UVMap')
        for loop in me.loops:
            layer.data[loop.index].uv = uv[loop.vertex_index]
    return link(bpy.data.objects.new(name, me), parent)


def bm_obj(name, bm, mat, parent, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    if smooth:
        smooth_all(me)
    return link(bpy.data.objects.new(name, me), parent)


def box(size, loc, mat, parent=None, rot=(0, 0, 0), bevel=0.0, offset=(0, 0, 0), name='box'):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bmesh.ops.translate(bm, vec=offset, verts=bm.verts)
    o = bm_obj(name, bm, mat, parent)
    o.location, o.rotation_euler = loc, rot
    if bevel:
        m = o.modifiers.new('bevel', 'BEVEL')
        m.width, m.segments = bevel, 2
    return o


def ball(r, loc, mat, parent=None, sub=2, scale=(1, 1, 1), name='ball'):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    o = bm_obj(name, bm, mat, parent, True)
    o.location, o.scale = loc, scale
    return o


def rod(p0, p1, r0, r1, mat, parent=None, seg=12, name='rod'):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=d.length)
    o = bm_obj(name, bm, mat, parent)
    smooth_all(o.data, [len(p.vertices) == 4 for p in o.data.polygons])
    o.location = (p0 + p1) / 2
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return o


def curve(splines, r, mat, parent=None, taper=None, cyclic=False, name='curve'):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = '3D', r, 1, True
    for pts in splines:
        s = cu.splines.new('POLY')
        s.points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            s.points[i].co = (p[0], p[1], p[2], 1)
            if taper:
                s.points[i].radius = taper(i / (len(pts) - 1))
        s.use_cyclic_u = cyclic
    cu.materials.append(mat)
    return link(bpy.data.objects.new(name, cu), parent)


# ------------------------------------------------------------------ materials
def mat(name, color, rough=0.6, metal=0.0, emit=None, estr=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = estr
    return m


def node(nt, kind, **props):
    n = nt.nodes.new(kind)
    for k, v in props.items():
        setattr(n, k, v)
    return n


def math_node(nt, op, a, b=None):
    n = node(nt, 'ShaderNodeMath', operation=op)
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def mix_color(nt, fac, a, b):
    n = node(nt, 'ShaderNodeMix', data_type='RGBA')
    for idx, v in ((0, fac), (6, a), (7, b)):
        if isinstance(v, (int, float)):
            n.inputs[idx].default_value = v
        elif isinstance(v, (tuple, list)):
            n.inputs[idx].default_value = (*v, 1)
        else:
            nt.links.new(v, n.inputs[idx])
    return n.outputs[2]


def wood(name, color, axis='Z', planks=9.0, rough=0.5):
    m = mat(name, color, rough)
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    tc = node(nt, 'ShaderNodeTexCoord')
    sep = node(nt, 'ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Object'], sep.inputs[0])
    seam = math_node(nt, 'GREATER_THAN', math_node(nt, 'FRACT', math_node(nt, 'MULTIPLY', sep.outputs[axis], planks)), 0.09)
    mp = node(nt, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1.3, 2.4, 13)
    nt.links.new(tc.outputs['Object'], mp.inputs[0])
    nz = node(nt, 'ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value, nz.inputs['Detail'].default_value = 1.4, 4
    nt.links.new(mp.outputs[0], nz.inputs['Vector'])
    ramp = node(nt, 'ShaderNodeValToRGB')
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.3, (*[c * 0.55 for c in color], 1)
    e[1].position, e[1].color = 0.72, (*[min(1, c * 1.5) for c in color], 1)
    nt.links.new(nz.outputs['Fac'], ramp.inputs[0])
    nt.links.new(mix_color(nt, seam, [c * 0.2 for c in color], ramp.outputs[0]), b.inputs['Base Color'])
    bump = node(nt, 'ShaderNodeBump')
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = 0.4, 0.025
    nt.links.new(seam, bump.inputs['Height'])
    nt.links.new(bump.outputs[0], b.inputs['Normal'])
    return m


def img_mat(name, rgb, rough=0.9, translucent=0.0):
    H, W = rgb.shape[:2]
    im = bpy.data.images.new(name, W, H, alpha=True)
    a = np.ones((H, W, 4), dtype=np.float32)
    a[..., :3] = rgb[::-1]
    im.pixels.foreach_set(a.ravel())
    im.pack()
    m = mat(name, (0.8, 0.8, 0.8), rough)
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    t = node(nt, 'ShaderNodeTexImage', image=im, extension='EXTEND')
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if translucent:
        tr, mx = node(nt, 'ShaderNodeBsdfTranslucent'), node(nt, 'ShaderNodeMixShader')
        nt.links.new(t.outputs['Color'], tr.inputs['Color'])
        mx.inputs[0].default_value = translucent
        nt.links.new(b.outputs[0], mx.inputs[1])
        nt.links.new(tr.outputs[0], mx.inputs[2])
        nt.links.new(mx.outputs[0], nt.nodes['Material Output'].inputs['Surface'])
    return m


def uvgrid(W, H):
    y, x = np.mgrid[0:H, 0:W]
    return (x + .5) / H, (y + .5) / H


def seg_dist(X, Y, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = np.clip(((X - a[0]) * dx + (Y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1)
    return np.hypot(X - a[0] - t * dx, Y - a[1] - t * dy)


def jolly_roger():
    X, Y = uvgrid(384, 256)
    img = np.full((256, 384, 3), 0.015, np.float32)
    white, c = (0.9, 0.87, 0.8), 0.75
    for a, b in [((c - .38, .5), (c + .38, .86)), ((c + .38, .5), (c - .38, .86))]:
        img[seg_dist(X, Y, a, b) < .042] = white
        for e in (a, b):
            for dx, dy in [(-.028, .034), (.034, -.028)]:
                img[np.hypot(X - e[0] - dx, Y - e[1] - dy) < .046] = white
    img[np.hypot(X - c, Y - .36) < .22] = white
    img[(np.abs(X - c) < .12) & (Y > .45) & (Y < .67)] = white
    for s in (-1, 1):
        img[np.hypot(X - c - s * .09, Y - .38) < .06] = 0.015
    img[(Y > .45) & (Y < .53) & (np.abs(X - c) < (Y - .45) * .5)] = 0.015
    for k in (-.06, 0, .06):
        img[(np.abs(X - c - k) < .008) & (Y > .57) & (Y < .67)] = 0.015
    return img


def canvas_tex(emblem=False, seed=1):
    rng = np.random.default_rng(seed)
    X, Y = uvgrid(512, 512)
    coarse = rng.random((17, 17))
    q = np.linspace(0, 16, 512)
    coarse = np.array([np.interp(q, np.arange(17), row) for row in coarse])
    coarse = np.array([np.interp(q, np.arange(17), col) for col in coarse.T]).T
    img = np.array((0.82, 0.74, 0.58), np.float32) * (0.9 + 0.12 * coarse + 0.06 * rng.random((512, 512)))[..., None]
    img[np.mod(X * 9, 1) < .03] *= 0.74
    for v in (0.2, 0.31):
        img[np.abs(Y - v) < .004] *= 0.66
        img[(np.abs(Y - v - .022) < .014) & (np.mod(X * 22, 1) < .1)] *= 0.5
    img[(Y < .035) | (Y > .965) | (X < .03) | (X > .97)] *= 0.7
    for _ in range(4):
        x, y, w, h = rng.random() * .8, .4 + rng.random() * .45, .07 + rng.random() * .1, .05 + rng.random() * .08
        img[(X > x) & (X < x + w) & (Y > y) & (Y < y + h)] *= 0.85
    if emblem:
        r, th = np.hypot(X - .5, Y - .57), np.arctan2(Y - .57, X - .5)
        star = (r < 0.05 + 0.23 * np.clip(np.cos(th * 4), 0, 1) ** 6 + 0.11 * np.clip(-np.cos(th * 4), 0, 1) ** 8) | (np.abs(r - .17) < .012)
        img[star] = np.array((0.45, 0.04, 0.02), np.float32) * (0.85 + 0.3 * coarse[star])[:, None]
        img[r < .042] = (0.82, 0.6, 0.2)
    return np.clip(img, 0, 1)


GOLD = mat('gold', (0.85, 0.52, 0.13), 0.28, 1.0)
IRON = mat('iron', (0.035, 0.035, 0.04), 0.38, 0.85)
BLACK = mat('black', (0.008, 0.007, 0.006), 0.7)
ROPE = mat('rope', (0.055, 0.035, 0.02), 0.9)
WOOD = wood('oak', (0.2, 0.095, 0.036), 'Z', 11)
WOODD = wood('dark_oak', (0.085, 0.036, 0.014), 'Z', 11)
DECK = wood('deck', (0.42, 0.25, 0.11), 'Y', 7, 0.65)
MAST = mat('mast', (0.17, 0.075, 0.025), 0.45)
TAR = wood('tar', (0.018, 0.022, 0.018), 'Z', 9, 0.35)
RED = wood('red_paint', (0.3, 0.018, 0.012), 'Z', 9, 0.4)
BLUE = wood('blue_paint', (0.015, 0.09, 0.2), 'Z', 14, 0.45)
WHITE = wood('white_paint', (0.6, 0.55, 0.45), 'Z', 14, 0.55)
GLASS = mat('glass_glow', (1.0, 0.55, 0.15), 0.2, emit=(1.0, 0.48, 0.12), estr=5.0)
SKIN = mat('skin', (0.5, 0.24, 0.14), 0.6)
SKIN2 = mat('skin2', (0.22, 0.1, 0.05), 0.6)
BEARD = mat('beard', (0.03, 0.014, 0.006), 0.9)
HAT = mat('hat', (0.015, 0.012, 0.011), 0.8)
CRIMSON = mat('cloth_red', (0.45, 0.02, 0.015), 0.85)
NAVY = mat('cloth_navy', (0.015, 0.035, 0.12), 0.85)
CREAM = mat('cloth_cream', (0.7, 0.62, 0.45), 0.9)
BREECH = mat('cloth_brown', (0.09, 0.045, 0.02), 0.9)
CANVAS = img_mat('canvas', canvas_tex(False, 2), translucent=0.38)
CANVAS2 = img_mat('canvas_patched', canvas_tex(False, 5), translucent=0.38)
EMBLEM = img_mat('canvas_emblem', canvas_tex(True, 3), translucent=0.3)
FLAG = img_mat('jolly_roger', jolly_roger(), 0.8, translucent=0.15)
PENNANT = mat('pennant', (0.6, 0.02, 0.01), 0.8)


# ------------------------------------------------------------------ hull
def spline(t, xs, ys):
    i = max(0, min(len(xs) - 2, int(np.searchsorted(xs, t, side='right')) - 1))
    h = xs[i + 1] - xs[i]
    s = (t - xs[i]) / h
    m0 = (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1]) if i > 0 else (ys[1] - ys[0]) / (xs[1] - xs[0])
    m1 = (ys[i + 2] - ys[i]) / (xs[i + 2] - xs[i]) if i + 2 < len(xs) else (ys[-1] - ys[-2]) / (xs[-1] - xs[-2])
    s2, s3 = s * s, s * s * s
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * m1


PU = [0, .1, .22, .36, .52, .68, .84, 1.0]
PS = [0, .50, .80, .94, 1.0, .99, .95, .90]
PR = [0, .02, .09, .21, .40, .59, .79, 1.0]


def ramp01(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


class Hull:
    def __init__(self, parent, L, ct, cw, ch, ck, bands, rake_bow, rake_stern, ns=64, nu=32):
        self.L, self.ct, self.cw, self.ch, self.ck, self.parent = L, ct, cw, ch, ck, parent
        self.rb, self.rs = rake_bow, rake_stern
        V, F, fm, mats = [], [], [], []
        for _, m in bands:
            if m not in mats:
                mats.append(m)
        col = nu + 1
        for side in (1, -1):
            base = len(V)
            for i in range(ns + 1):
                for j in range(nu + 1):
                    V.append(self.surf(i / ns, j / nu, side))
            for i in range(ns):
                for j in range(nu):
                    a, b, c, d = base + i * col + j, base + (i + 1) * col + j, base + (i + 1) * col + j + 1, base + i * col + j + 1
                    F.append((a, d, c, b) if side > 0 else (a, b, c, d))
                    u = (j + .5) / nu
                    fm.append(mats.index(next(m for lim, m in bands if u <= lim)))
        other = col * (ns + 1)
        for i, flip in ((0, True), (ns, False)):
            ring = [i * col + j for j in range(col)] + [other + i * col + j for j in range(nu, 0, -1)]
            F.append(tuple(ring[::-1] if flip else ring))
            fm.append(mats.index(bands[-3][1]))
        self.obj = mesh('hull', V, F, mats=mats, fm=fm, parent=parent)
        flags = [len(p.vertices) == 4 for p in self.obj.data.polygons]
        smooth_all(self.obj.data, flags)
        curve([[self.surf(0, j / 30, 1) for j in range(30, -1, -1)] + [self.surf(0, j / 30, -1) for j in range(1, 31)]], .022, GOLD, parent, cyclic=True, name='transom_trim')

    def h(self, t):
        return spline(t, self.ct, self.ch)

    def surf(self, t, u, side):
        w = max(0.015, spline(t, self.ct, self.cw))
        h, k = self.h(t), spline(t, self.ct, self.ck)
        s, r = float(np.interp(u, PU, PS)), float(np.interp(u, PU, PR))
        x = -self.L / 2 + t * self.L - self.rb * (1 - r) * ramp01((t - .8) / .2) - self.rs * r * ramp01((.14 - t) / .14)
        return Vector((x, side * w * s, k + (h - k) * r))

    def u_at_z(self, t, z):
        h, k = self.h(t), spline(t, self.ct, self.ck)
        return float(np.interp((z - k) / (h - k), PR, PU))

    def t_of(self, x):
        return (x + self.L / 2) / self.L

    def deck_z(self, x, drop):
        return self.h(self.t_of(x)) - drop

    def deck(self, drop, t0=0.0, t1=0.972):
        V, F = [], []
        n = 56
        for i in range(n + 1):
            t = t0 + (t1 - t0) * i / n
            z = self.h(t) - drop
            p = self.surf(t, self.u_at_z(t, z), 1)
            V += [Vector((p.x, p.y * .985, z)), Vector((p.x, -p.y * .985, z))]
        for i in range(n):
            a = i * 2
            F.append((a, a + 1, a + 3, a + 2))
        mesh('deck', V, F, DECK, parent=self.parent)

    def rail(self, u, r, m, out=1.014, t0=0.0, t1=1.0):
        curve([[self.surf(t0 + (t1 - t0) * i / 60, u, s) * 1 + Vector((0, s * (out - 1) * abs(self.surf(t0 + (t1 - t0) * i / 60, u, s).y), 0)) for i in range(61)] for s in (1, -1)], r, m, self.parent, name='wale')

    def castle(self, t0, t1, height, inset, wall, rails=True):
        n = 14
        rows = []
        for i in range(n + 1):
            t = t0 + (t1 - t0) * i / n
            p, q = self.surf(t, 1, 1), self.surf(t, 1, -1)
            rows.append([p, q, Vector((p.x, p.y * inset, p.z + height)), Vector((q.x, q.y * inset, q.z + height))])
        V = [v for r in rows for v in r]
        walls, roof = [], []
        for i in range(n):
            a, b = i * 4, (i + 1) * 4
            walls += [(a, a + 2, b + 2, b), (a + 1, b + 1, b + 3, a + 3)]
            roof.append((a + 2, a + 3, b + 3, b + 2))
        walls += [(0, 1, 3, 2), (n * 4, n * 4 + 2, n * 4 + 3, n * 4 + 1)]
        mesh('castle', V, walls, wall, parent=self.parent)
        mesh('castle_deck', V, roof, DECK, parent=self.parent)
        curve([[r[i] for r in rows] for i in (2, 3)] + [[rows[0][2], rows[0][3]], [rows[-1][2], rows[-1][3]]], 0.035, GOLD, self.parent)
        if rails:
            up = Vector((0, 0, .2))
            loop = [r[2] for r in rows] + [r[3] for r in rows[::-1]]
            curve([[p + up for p in loop]], 0.022, WOODD, self.parent, cyclic=True)
            curve([[p, p + up] for p in loop[::2]] + [[rows[0][2].lerp(rows[0][3], k / 6), rows[0][2].lerp(rows[0][3], k / 6) + up] for k in range(1, 6)], 0.018, GOLD, self.parent)
        return rows

    def foam(self, material, wake=5.0, width=0.34):
        pts = []
        n = 44
        for side, rng_ in ((1, range(n + 1)), (-1, range(n, -1, -1))):
            for i in rng_:
                t = i / n
                p = self.surf(t, self.u_at_z(t, 0.03), side)
                pts.append((Vector((p.x, p.y, 0.05)), Vector((p.x + (t - .5) * width, p.y + side * width * (1.3 - .4 * t), 0.05))))
        V, F, A = [], [], []
        for inner, outer in pts:
            V += [inner, outer]
            A += [1.0, 0.0]
        for i in range(len(pts)):
            a, b = i * 2, ((i + 1) % len(pts)) * 2
            F.append((a, a + 1, b + 1, b))
        base = len(V)
        x0 = -self.L / 2
        w0 = spline(0, self.ct, self.cw) * .8
        for i in range(13):
            k = i / 12
            x, w = x0 - wake * k, w0 * (1 + 1.3 * k)
            V += [Vector((x, w, .04)), Vector((x, 0, .04)), Vector((x, -w, .04))]
            A += [0.0, .9 * (1 - k), 0.0]
        for i in range(12):
            a, b = base + i * 3, base + i * 3 + 3
            F += [(a, b, b + 1, a + 1), (a + 1, b + 1, b + 2, a + 2)]
        o = mesh('foam', V, F, material, True, self.parent)
        ca = o.data.color_attributes.new('a', 'FLOAT_COLOR', 'POINT')
        ca.data.foreach_set('color', np.repeat(np.array(A, np.float32), 4))


def foam_material():
    m = mat('foam', (0.82, 0.86, 0.86), 0.85)
    nt = m.node_tree
    b, out = nt.nodes['Principled BSDF'], nt.nodes['Material Output']
    geo, mp, nz = node(nt, 'ShaderNodeNewGeometry'), node(nt, 'ShaderNodeMapping'), node(nt, 'ShaderNodeTexNoise')
    nt.links.new(geo.outputs['Position'], mp.inputs[0])
    nz.inputs['Scale'].default_value, nz.inputs['Detail'].default_value = 3.6, 5
    nt.links.new(mp.outputs[0], nz.inputs['Vector'])
    at = node(nt, 'ShaderNodeAttribute', attribute_name='a')
    mr = node(nt, 'ShaderNodeMapRange')
    mr.inputs[1].default_value, mr.inputs[2].default_value = 0.44, 0.6
    nt.links.new(nz.outputs['Fac'], mr.inputs[0])
    fac = math_node(nt, 'MULTIPLY', at.outputs['Fac'], mr.outputs[0])
    tr, mx = node(nt, 'ShaderNodeBsdfTransparent'), node(nt, 'ShaderNodeMixShader')
    nt.links.new(fac, mx.inputs[0])
    nt.links.new(tr.outputs[0], mx.inputs[1])
    nt.links.new(b.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs['Surface'])
    for f in (1, END):
        mp.inputs['Location'].default_value = (f / FPS * 1.4, 0, 0)
        mp.inputs['Location'].keyframe_insert('default_value', frame=f)
    return m


FOAM = foam_material()


# ------------------------------------------------------------------ cloth: sails and flags
def keys_for(o, V, shapes, values, step=2):
    o.shape_key_add(name='Basis', from_mix=False)
    for name, fn in shapes.items():
        k = o.shape_key_add(name=name, from_mix=False)
        k.slider_min, k.slider_max = -1, 1
        for n, p in enumerate(V):
            k.data[n].co = fn(n, p)
    kb = o.data.shape_keys.key_blocks
    for f in range(1, END + 1, step):
        for name, v in values(f / FPS).items():
            kb[name].value = v
            kb[name].keyframe_insert('value', frame=f)


def sail(parent, tl, tr, bl, br, belly, material, arc=0.0, amp=0.05, speed=0.9, nu=22, nv=16):
    tl, tr, bl, br, belly = map(Vector, (tl, tr, bl, br, belly))
    V, UV, W, UVp = [], [], [], []
    for j in range(nv + 1):
        v = j / nv
        for i in range(nu + 1):
            u = i / nu
            p = tl.lerp(tr, u).lerp(bl.lerp(br, u), v)
            s = math.sin(math.pi * min(1, v * .84 + .02)) ** .8 * math.sin(math.pi * (u * .96 + .02)) ** .6
            p += belly * s
            p.z += arc * math.sin(math.pi * u) * v ** 3
            V.append(p)
            UV.append((u, 1 - v))
            W.append(s)
            UVp.append((u, v))
    F = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
    o = mesh('sail', V, F, material, True, parent, uv=UV)
    bd = belly.normalized()

    def rip(fn):
        def f(n, p):
            u, v = UVp[n]
            return p + bd * amp * v * (.35 + .65 * math.sin(math.pi * u)) * fn(TAU * (1.4 * u + .9 * v))
        return f
    ph = random.random() * TAU
    keys_for(o, V, {'ripA': rip(math.sin), 'ripB': rip(math.cos), 'puff': lambda n, p: p + belly * .16 * W[n]},
             lambda t: {'ripA': math.cos(TAU * speed * t + ph), 'ripB': math.sin(TAU * speed * t + ph), 'puff': math.sin(TAU * .3 * t + ph)})
    return o


def flag(parent, origin, length, height, material, amp=0.17, speed=1.9, taper=0.0):
    nu, nv = 30, 14
    V, UV = [], []
    for j in range(nv + 1):
        for i in range(nu + 1):
            u, v = i / nu, j / nv
            V.append(Vector(origin) + Vector((u * length, 0, -height * (v + taper * u * (.5 - v)) - .07 * u * u)))
            UV.append((u, 1 - v))
    F = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
    o = mesh('flag', V, F, material, True, parent, uv=UV)

    def wave(fn):
        def f(n, p):
            u = (n % (nu + 1)) / nu
            return p + Vector((0, amp * u * fn(TAU * 1.5 * u), .035 * u * fn(TAU * u + 1)))
        return f
    keys_for(o, V, {'waveA': wave(math.sin), 'waveB': wave(math.cos)},
             lambda t: {'waveA': math.cos(TAU * speed * t), 'waveB': -math.sin(TAU * speed * t)}, step=1)


# ------------------------------------------------------------------ fittings
def lantern(parent, p, energy=12.0, s=1.0):
    p = Vector(p)
    rod(p, p + Vector((0, 0, .05 * s)), .07 * s, .08 * s, GOLD, parent)
    ball(.075 * s, p + Vector((0, 0, .13 * s)), GLASS, parent, scale=(1, 1, 1.15))
    rod(p + Vector((0, 0, .2 * s)), p + Vector((0, 0, .3 * s)), .09 * s, .01, GOLD, parent)
    curve([[p + Vector((math.cos(a) * .078 * s, math.sin(a) * .078 * s, z * s)) for z in (.05, .2)] for a in (0, TAU / 4, TAU / 2, 3 * TAU / 4)], .007 * s, GOLD, parent)
    light = bpy.data.lights.new('lantern', 'POINT')
    light.energy, light.color, light.shadow_soft_size = energy, (1.0, 0.55, 0.2), 0.09
    lo = link(bpy.data.objects.new('lantern_light', light), parent)
    lo.location = p + Vector((0, 0, .36 * s))


def window(parent, p, rot, w, h):
    e = empty('window', p, parent, rot)
    box((.04, w + .05, h + .05), (0, 0, 0), GOLD, e, bevel=.008)
    box((.052, w, h), (0, 0, 0), GLASS, e)
    box((.064, .014, h), (0, 0, 0), GOLD, e)
    box((.064, w, .014), (0, 0, 0), GOLD, e)


def lathe(parent, profile, material, sx=1.0, sy=1.0, seg=20, name='lathe'):
    V, F = [], []
    for r, z in profile:
        V += [(math.cos(TAU * i / seg) * r * sx, math.sin(TAU * i / seg) * r * sy, z) for i in range(seg)]
    for j in range(len(profile) - 1):
        for i in range(seg):
            a, b = j * seg + i, j * seg + (i + 1) % seg
            F.append((a, b, b + seg, a + seg))
    F.append(tuple(range(seg - 1, -1, -1)))
    F.append(tuple(range((len(profile) - 1) * seg, len(profile) * seg)))
    return mesh(name, V, F, material, True, parent)


TORSO = [(.072, 0), (.088, .03), (.08, .09), (.1, .17), (.108, .23), (.092, .28), (.045, .31)]


def bust(e, z, shirt, skin, hat, beard, patch):
    """torso, neck, head with a face and headgear; z is the hip height, facing +x"""
    t = lathe(e, TORSO, shirt, .8, 1.15, name='torso')
    t.location.z = z
    lathe(e, [(.092, 0), (.095, .035)], BLACK, .8, 1.13).location.z = z + .015
    box((.02, .04, .032), (.078, 0, z + .032), GOLD, e, bevel=.004)
    rod((0, 0, z + .29), (0, 0, z + .34), .032, .032, skin, e, 10)
    h = z + .4
    ball(.078, (0, 0, h), skin, e, 3, (1, .94, 1.04))
    for s in (-1, 1):
        ball(.011, (.071, s * .028, h + .01), BLACK, e, 1)
        rod((.074, s * .014, h + .033), (.069, s * .046, h + .037), .006, .006, BEARD, e, 6)
        ball(.018, (-.004, s * .075, h - .004), skin, e, 1, (.6, .5, 1))
    ball(.018, (.08, 0, h - .012), skin, e, 2, (1, .8, .9))
    if beard:
        ball(.055, (.036, 0, h - .05), BEARD, e, 2, (.8, 1.1, .85))
        ball(.02, (.076, 0, h - .034), BEARD, e, 2, (.5, 2.0, .45))
    else:
        rod((.072, -.022, h - .038), (.072, .022, h - .038), .005, .005, BLACK, e, 6)
    if patch:
        ball(.022, (.069, .029, h + .01), BLACK, e, 2, (.45, 1, 1))
        curve([[(math.cos(a) * .08, math.sin(a) * .076, h + .012 + .03 * math.sin(a)) for a in np.linspace(0, TAU, 24)]], .004, BLACK, e, cyclic=True)
    if hat == 'bandana':
        lathe(e, [(.082, .016), (.083, .034), (.07, .064), (.04, .084), (.008, .09)], CRIMSON, 1.0, .96).location.z = h
        ball(.022, (-.082, 0, h + .02), CRIMSON, e, 2)
        for s in (-1, 1):
            rod((-.085, 0, h + .015), (-.12, s * .03, h - .06), .014, .003, CRIMSON, e, 6)
    else:
        seg = 36
        V, F = [], []
        for r_, lift in ((.07, 0), (.115, .35), (.165, 1.0)):
            for i in range(seg):
                a = TAU * i / seg
                side = .5 - .5 * math.cos(3 * a)
                rr = r_ * (1 - .2 * side * lift)
                V.append((math.cos(a) * rr, math.sin(a) * rr, h + .048 + .07 * side * lift * lift))
        for j in range(2):
            for i in range(seg):
                a, b = j * seg + i, j * seg + (i + 1) % seg
                F.append((a, b, b + seg, a + seg))
        brim = mesh('brim', V, F, HAT, True, e)
        m = brim.modifiers.new('solid', 'SOLIDIFY')
        m.thickness, m.offset = .012, 0
        curve([V[2 * seg:]], .007, GOLD, e, cyclic=True)
        lathe(e, [(.078, .04), (.074, .09), (.055, .112), (.01, .118)], HAT).location.z = h


def elbow(sh, hand, upper, fore, pole):
    d = hand - sh
    n = d.normalized()
    L = min(d.length, upper + fore - 1e-3)
    a = (upper * upper - fore * fore + L * L) / (2 * L)
    q = pole - n * pole.dot(n)
    return sh + n * a + q.normalized() * math.sqrt(max(0, upper * upper - a * a))


class Arm:
    UP, FORE = .17, .17

    def __init__(self, parent, shirt, skin):
        self.a = rod((0, 0, 0), (0, 0, 1), .042, .032, shirt, parent, 10)
        self.b = rod((0, 0, 0), (0, 0, 1), .033, .024, shirt, parent, 10)
        self.j = ball(.033, (0, 0, 0), shirt, parent, 2)
        self.s = ball(.046, (0, 0, 0), shirt, parent, 2)
        self.h = ball(.033, (0, 0, 0), skin, parent, 2, (1.1, .9, .9))

    def pose(self, sh, hand, side, frame=None):
        el = elbow(sh, hand, self.UP, self.FORE, Vector((-.35, side * 1.0, -.6)))
        d = hand - el
        hand = el + d.normalized() * min(d.length, self.FORE)
        for o, p, q in ((self.a, sh, el), (self.b, el, hand)):
            o.location = (p + q) / 2
            o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference((q - p).normalized())
            o.scale = (1, 1, (q - p).length)
        self.s.location, self.j.location, self.h.location = sh, el, hand
        if frame:
            for o in (self.a, self.b):
                for path in ('location', 'rotation_quaternion', 'scale'):
                    o.keyframe_insert(path, frame=frame)
            for o in (self.s, self.j, self.h):
                o.keyframe_insert('location', frame=frame)
        return hand


def person(parent, p, shirt, skin=SKIN, hat='bandana', yaw=0.0, pose='rest', sway=True, beard=False, patch=False):
    e = empty('crew', p, parent, (0, 0, yaw))
    for s in (-1, 1):
        rod((0, s * .065, .02), (.005, s * .055, .27), .042, .06, BREECH, e, 10)
        box((.13, .07, .07), (.025, s * .067, .035), BLACK, e, bevel=.022)
    bust(e, .25, shirt, skin, hat, beard, patch)
    hands = {
        'rest': (Vector((.03, -.17, .24)), Vector((.03, .17, .24))),
        'point': (Vector((.33, -.14, .62)), Vector((.03, .17, .24))),
        'wheel': (Vector((.26, -.13, .44)), Vector((.26, .13, .44))),
        'spy': (Vector((.19, -.035, .66)), Vector((.29, .03, .65))),
        'haul': (Vector((.2, -.07, .66)), Vector((.22, .07, .54))),
    }[pose]
    for s, hand in zip((-1, 1), hands):
        Arm(e, shirt, skin).pose(Vector((0, s * .13, .49)), hand, s)
    if pose == 'spy':
        rod((.09, -.02, .66), (.27, .012, .66), .022, .028, GOLD, e, 12)
        rod((.27, .012, .66), (.42, .04, .66), .028, .038, WOODD, e, 12)
        rod((.42, .04, .66), (.45, .046, .66), .042, .042, GOLD, e, 12)
    if sway:
        ph = random.random() * TAU
        for f in range(1, END + 1, 6):
            e.rotation_euler = (.045 * math.sin(f / FPS * 2 + ph), .025 * math.sin(f / FPS * 1.4 + ph), yaw + .16 * math.sin(f / FPS * .8 + ph))
            e.keyframe_insert('rotation_euler', frame=f)
    return e


def barrel(parent, p, r=.14):
    p = Vector(p)
    rod(p, p + Vector((0, 0, r * 1.1)), r * .82, r, WOOD, parent, 14)
    rod(p + Vector((0, 0, r * 1.1)), p + Vector((0, 0, r * 2.2)), r, r * .82, WOOD, parent, 14)
    curve([[p + Vector((math.cos(TAU * i / 20) * rr, math.sin(TAU * i / 20) * rr, z)) for i in range(20)] for z, rr in ((r * .25, r * .88), (r * 1.95, r * .88))], .012, IRON, parent, cyclic=True)


def ropes(parent, lines, r=0.009):
    curve(lines, r, ROPE, parent, name='rigging')


# ------------------------------------------------------------------ galleon
def galleon():
    root = empty('galleon')
    H = Hull(root, 9.0, [0, .12, .3, .5, .68, .82, .93, 1.0], [.92, 1.14, 1.32, 1.38, 1.30, 1.02, .58, .02],
             [1.72, 1.45, 1.08, .92, .92, 1.05, 1.30, 1.55], [-.2, -.55, -.7, -.72, -.70, -.60, -.35, .25],
             [(.55, TAR), (.66, WOOD), (.86, RED), (.95, WOOD), (1, WOODD)], .55, .38)
    H.deck(.28)
    for u, r, m, o in ((.555, .03, GOLD, 1.012), (.66, .05, WOODD, 1.012), (.86, .045, GOLD, 1.012), (1.0, .055, WOODD, 1.0), (.93, .016, GOLD, 1.02), (.34, .025, BLACK, 1.01)):
        H.rail(u, r, m, o)
    H.castle(0.0, .24, .44, .92, WOOD)
    H.castle(.79, .91, .24, .9, WOODD)
    # stern: windows, name board, lanterns, rudder
    tilt = -math.atan(.38 / (1.72 + .2))
    for z, ys, w, h in ((1.22, np.linspace(-.56, .56, 5), .17, .25), (.72, np.linspace(-.42, .42, 4), .15, .17)):
        x = H.surf(0, H.u_at_z(0, z), 1).x - .02
        for y in ys:
            window(root, (x, y, z), (0, tilt, 0), w, h)
        curve([[(x - .03, -.72, z - h / 2 - .09), (x - .03, .72, z - h / 2 - .09)]], .028, GOLD, root)
    xb = H.surf(0, 1, 1).x
    for y in np.linspace(-.45, .45, 4):
        window(root, (xb - .015, y, H.h(0) + .22), (0, 0, 0), .15, .2)
    for s in (-1, 1):
        for t in (.05, .11, .17):
            p = H.surf(t, 1, s)
            window(root, (p.x, p.y * .965, p.z + .22), (0, 0, s * TAU / 4), .13, .17)
    for y, dz in ((-.6, 0), (0, .12), (.6, 0)):
        rod((H.surf(0, 1, 1).x - .02, y, H.h(0) + .4), (H.surf(0, 1, 1).x - .02, y, H.h(0) + .68 + dz), .028, .022, WOODD, root)
        lantern(root, (H.surf(0, 1, 1).x - .02, y, H.h(0) + .66 + dz), 9, 1.25 if dz else 1.0)
    box((.07, .1, 1.1), (-4.82, 0, .1), WOODD, root, (0, -.18, 0), .02)
    # guns
    guns = {1: [], -1: []}
    for s in (1, -1):
        for t in np.linspace(.25, .70, 6):
            p = H.surf(float(t), .765, s)
            box((.34, .05, .31), p + Vector((0, s * .005, 0)), GOLD, root, bevel=.012)
            box((.27, .07, .24), p + Vector((0, s * .01, 0)), BLACK, root)
            box((.28, .035, .25), p + Vector((0, s * .06, .15)), RED, root, (s * math.radians(112), 0, 0), .008, (0, 0, -.125))
            gun = empty('gun', p, root)
            rod((0, -s * .2, -.02), (0, s * .36, -.02), .07, .05, IRON, gun)
            rod((0, s * .33, -.02), (0, s * .39, -.02), .066, .066, IRON, gun)
            ball(.028, (0, s * .392, -.02), BLACK, gun, 1)
            guns[s].append((gun, p))
    # masts and sails
    deck = lambda x: H.deck_z(x, .28)
    masts = [  # x, lower top, head, sails (yard z, foot z, width, belly, material)
        (-.1, 3.55, 6.55, [(3.3, 1.62, 3.7, .6, EMBLEM), (4.92, 3.68, 2.95, .48, CANVAS), (6.1, 5.2, 2.05, .32, CANVAS2)]),
        (2.35, 3.25, 5.75, [(3.02, 1.78, 3.0, .5, CANVAS2), (4.4, 3.36, 2.35, .4, CANVAS), (5.42, 4.66, 1.65, .27, CANVAS)]),
        (-2.75, 3.15, 4.75, [(4.38, 3.4, 1.7, .28, CANVAS2)]),
    ]
    rig = []
    for mx, low, head, sails in masts:
        z0 = deck(mx) - .1
        rod((mx, 0, z0), (mx, 0, low + .15), .115, .085, MAST, root)
        rod((mx + .02, 0, low - .1), (mx + .02, 0, head), .07, .035, MAST, root)
        ball(.06, (mx + .02, 0, head + .03), GOLD, root)
        rod((mx, 0, low), (mx, 0, low + .06), .3, .32, WOOD, root, 16)
        rim = [(mx + math.cos(TAU * i / 16) * .31, math.sin(TAU * i / 16) * .31, low + .24) for i in range(16)]
        curve([rim], .018, WOODD, root, cyclic=True)
        curve([[(p[0], p[1], low + .05), p] for p in rim[::2]], .014, GOLD, root)
        for zt in (z0 + .4, z0 + .9, low - .5):
            rod((mx, 0, zt), (mx, 0, zt + .07), .122, .12, IRON, root)
        for yt, yf, w, belly, m in sails:
            brace = math.radians(-20 if yf < 2 else -30)
            piv = empty('yard', (mx, 0, 0), root, (0, 0, brace))
            turn = lambda x, y, z, mx=mx, b=brace: (mx + (x - mx) * math.cos(b) - y * math.sin(b), (x - mx) * math.sin(b) + y * math.cos(b), z)
            x = mx + .13
            for s in (-1, 1):
                rod((x - mx, 0, yt), (x - mx, s * (w / 2 + .1), yt), .058, .028, MAST, piv, 10)
            sail(piv, (.16, -w / 2, yt - .04), (.16, w / 2, yt - .04), (.23, -w / 2 * .96, yf), (.23, w / 2 * .96, yf),
                 (belly, 0, 0), m, arc=(yt - yf) * .14)
            for s in (-1, 1):
                rig.append([turn(x + .1, s * w / 2 * .96, yf), (x - .55, s * max(w * .42, .8), yf - .55)])
                rig.append([turn(x, s * (w / 2 + .08), yt), (mx, 0, min(head, yt + .7))])
        t = H.t_of(mx)
        for s in (-1, 1):
            feet = [H.surf(t - .012 - .028 * i, 1.0, s) for i in range(4)]
            top = Vector((mx - .03, s * .09, low))
            rig += [[f, top] for f in feet]
            rig += [[f.lerp(top, k) for f in feet] for k in np.linspace(.1, .86, 10)]
            for dx in (-.12, -.26):
                rig.append([(mx + dx, s * .3, low + .05), (mx, 0, head - .25)])
    bow_tip = Vector((6.35, 0, 2.6))
    rod((3.85, 0, 1.12), bow_tip, .11, .04, MAST, root)
    rig += [[(2.35, 0, 5.7), bow_tip], [(2.35, 0, 3.25), (5.2, 0, 2.0)], [(-.1, 0, 6.5), (2.35, 0, 3.3)], [(-.1, 0, 3.5), (1.9, 0, deck(1.9))],
            [(-.1, 0, 6.5), (-2.75, 0, 4.7)], [(-2.75, 0, 4.7), (-4.6, 0, H.h(0) + .5)], [bow_tip, (4.7, 0, .7)]]
    ropes(root, rig)
    sail(root, (2.4, 0, 5.3), (2.4, 0, 5.3), (6.15, 0, 2.62), (3.3, -.15, 2.05), (0, -.3, 0), CANVAS, amp=.04, speed=1.1)
    sail(root, (2.4, 0, 4.2), (2.4, 0, 4.2), (5.25, 0, 2.2), (2.95, -.08, 1.9), (0, -.2, 0), CANVAS2, amp=.035, speed=1.25)
    # mizzen lateen
    lo, hi = Vector((-1.95, -.06, 1.65)), Vector((-4.1, -.06, 4.0))
    rod(lo, hi, .045, .025, MAST, root)
    sail(root, hi, hi, lo, (-4.2, -.3, 1.95), (0, -.3, 0), CANVAS, amp=.03, speed=1.0)
    # colours
    rod((-.08, 0, 6.5), (-.08, 0, 7.35), .022, .018, MAST, root)
    flag(root, (-.08, 0, 7.33), 1.45, .9, FLAG)
    rod((2.37, 0, 5.75), (2.37, 0, 6.3), .018, .014, MAST, root)
    flag(root, (2.37, 0, 6.28), 1.25, .24, PENNANT, .12, 2.3, taper=.85)
    # deck life
    z = deck(-2.15)
    rod((-2.15, 0, z), (-2.15, 0, z + .42), .06, .05, WOODD, root)
    wheel = [(-2.09, math.cos(TAU * i / 24) * .24, z + .46 + math.sin(TAU * i / 24) * .24) for i in range(24)]
    curve([wheel], .024, WOOD, root, cyclic=True)
    curve([[(-2.09, 0, z + .46), (-2.09, math.cos(TAU * i / 8) * .3, z + .46 + math.sin(TAU * i / 8) * .3)] for i in range(8)], .016, GOLD, root)
    person(root, (-2.36, 0, z), NAVY, hat='tricorn', pose='wheel', beard=True, sway=False)
    person(root, (.75, -.62, deck(.75)), CREAM, SKIN2, yaw=-1.4, pose='haul')
    person(root, (-1.15, -.6, deck(-1.15)), CRIMSON, yaw=-1.1, beard=True, patch=True)
    person(root, (3.05, -.3, H.h(H.t_of(3.05)) + .24), CREAM, yaw=-.5, pose='point')
    person(root, (-.12, -.2, 3.6), CRIMSON, SKIN2, yaw=-.4, pose='point')
    person(root, (-3.7, -.55, H.h(H.t_of(-3.7)) + .44), NAVY, hat='tricorn', yaw=-1.0, pose='spy', beard=True)
    for x in (1.45, -.85):
        zz = deck(x)
        box((.6, .7, .07), (x, 0, zz + .04), WOODD, root, bevel=.015)
        curve([[(x - .27, y, zz + .085), (x + .27, y, zz + .085)] for y in np.linspace(-.28, .28, 7)], .012, BLACK, root)
    rod((.75, 0, deck(.75)), (.75, 0, deck(.75) + .35), .16, .12, WOOD, root, 10)
    curve([[(.75 - math.cos(a) * .42, -math.sin(a) * .42, deck(.75) + .3), (.75 + math.cos(a) * .42, math.sin(a) * .42, deck(.75) + .3)] for a in (0, TAU / 4)], .025, WOODD, root)
    for x, y in ((1.75, .8), (1.98, .66), (-1.5, -.85), (-1.72, -.8), (-1.6, .9)):
        barrel(root, (x, y, deck(x)))
    # anchor and figurehead
    a = H.surf(.875, .82, -1) + Vector((0, -.1, 0))
    rod(a + Vector((0, 0, .28)), a + Vector((0, 0, -.45)), .035, .035, IRON, root)
    rod(a + Vector((-.24, 0, .18)), a + Vector((.24, 0, .18)), .03, .03, WOODD, root)
    curve([[a + Vector((math.sin(q) * .27, 0, -.25 - math.cos(q) * .22)) for q in np.linspace(-1.5, 1.5, 14)]], .036, IRON, root)
    c = Vector((4.6, 0, H.h(1) - .45))
    curve([[c + Vector((math.cos(q) * (.42 - q * .04), 0, math.sin(q) * (.42 - q * .04))) for q in np.linspace(.2, 8.6, 60)]], .1, GOLD, root, taper=lambda k: 1 - .75 * k)
    ball(.09, c, GOLD, root)
    H.foam(FOAM, 6.5, .4)
    return root, H, guns


# ------------------------------------------------------------------ sloop
def sloop():
    root = empty('sloop')
    H = Hull(root, 4.2, [0, .12, .3, .5, .68, .82, .93, 1.0], [.4, .62, .72, .74, .68, .5, .27, .015],
             [.78, .66, .5, .45, .46, .55, .68, .82], [.14, -.24, -.38, -.4, -.38, -.3, -.18, .12],
             [(.55, TAR), (.7, WHITE), (.9, BLUE), (1, WOODD)], .3, .2, 40, 24)
    H.deck(.14)
    for u, r, m in ((.555, .02, GOLD), (.9, .022, GOLD), (1.0, .035, WOODD)):
        H.rail(u, r, m)
    lantern(root, (H.surf(0, 1, 1).x + .03, 0, H.h(0) + .02), 7, .8)
    box((.6, .55, .22), (-.6, 0, .42), WOOD, root, bevel=.03)
    box((.3, .05, .85), (-2.27, 0, .05), WOODD, root, (0, .2, 0), .012)
    hz = H.h(0) + .06
    curve([[(-2.34, 0, .42), (-2.34, 0, hz), (-1.95, .02, hz + .06), (-1.26, .08, H.deck_z(-1.45, .14) + .46)]], .024, WOOD, root)
    mx = .35
    rod((mx, 0, .2), (mx, 0, 4.15), .075, .035, MAST, root)
    bt = Vector((3.15, 0, 1.15))
    rod((1.8, 0, .6), bt, .055, .025, MAST, root)
    throat, peak = Vector((mx - .05, 0, 2.75)), Vector((-1.35, -.45, 3.65))
    tack, clew = Vector((mx - .05, 0, .95)), Vector((-2.15, -.65, 1.05))
    rod(tack, clew, .045, .035, MAST, root)
    rod(throat, peak, .04, .025, MAST, root)
    sail(root, throat, peak, tack, clew, (0, -.42, 0), CANVAS2, amp=.05)
    sail(root, (mx + .05, 0, 3.85), (mx + .05, 0, 3.85), (3.05, 0, 1.18), (.75, -.3, 1.0), (0, -.28, 0), CANVAS, amp=.045, speed=1.2)
    ropes(root, [[(mx, 0, 4.1), bt], [(mx, 0, 4.1), H.surf(.04, 1, 1)], [(mx, 0, 4.1), H.surf(.04, 1, -1)], [(mx, 0, 3.7), H.surf(.52, 1, 1)],
                 [(mx, 0, 3.7), H.surf(.52, 1, -1)], [(mx, 0, 4.1), peak], [clew, H.surf(.03, 1, -1)]], .008)
    flag(root, (mx, 0, 4.4), .9, .2, PENNANT, .09, 2.5, taper=.85)
    rod((mx, 0, 4.1), (mx, 0, 4.42), .014, .012, MAST, root)
    person(root, (-1.45, .1, H.deck_z(-1.45, .14)), NAVY, hat='tricorn', pose='wheel', beard=True)
    person(root, (1.15, .25, H.deck_z(1.15, .14)), CRIMSON, SKIN2, yaw=.8, pose='point')
    barrel(root, (1.0, -.3, H.deck_z(1.0, .14)), .11)
    H.foam(FOAM, 3.2, .26)
    return root


# ------------------------------------------------------------------ rowboat
def rowboat():
    root = empty('rowboat')
    H = Hull(root, 2.3, [0, .15, .35, .5, .65, .85, 1.0], [.3, .45, .53, .54, .5, .31, .015], [.37, .33, .31, .3, .31, .36, .45],
             [-.05, -.13, -.16, -.16, -.15, -.09, .16], [(.6, BLUE), (.82, WHITE), (1, WOODD)], .24, .08, 30, 18)
    # open boat: drop the end caps at the bow, keep the transom, and give the shell thickness
    solid = H.obj.modifiers.new('solid', 'SOLIDIFY')
    solid.thickness, solid.offset = .035, -1
    H.rail(1.0, .028, WOOD, 1.0)
    H.rail(.62, .012, GOLD)
    box((1.45, .44, .03), (-.08, 0, -.02), DECK, root)
    for x in (-.86, -.15, .45):
        t = H.t_of(x)
        wide = 2 * min(H.surf(H.t_of(x + d), H.u_at_z(H.t_of(x + d), .15), 1).y for d in (-.09, .09)) - .03
        box((.17, wide, .04), (x, 0, .16), WOOD, root, bevel=.01)
    period = 1.9
    for k, seat in enumerate((-.15, .45)):
        xo = seat - .27
        oars = {}
        for s in (1, -1):
            e = empty('oar', (xo, s * .52, .36), root)
            rod((0, -s * .4, 0), (0, s * 1.02, 0), .02, .017, MAST, e, 8)
            rod((0, -s * .42, 0), (0, -s * .3, 0), .028, .028, ROPE, e, 8)
            blade = box((.022, .4, .16), (0, s * 1.17, 0), WHITE, e, bevel=.008)
            oars[s] = (e, blade)
            rod((xo, s * .5, .3), (xo, s * .53, .42), .018, .014, IRON, root, 8)
        pivot = empty('rower', (seat, 0, .2), root)
        shirt, skin = (CRIMSON, SKIN) if k else (CREAM, SKIN2)
        face = empty('face', (0, 0, 0), pivot, (0, 0, TAU / 2))  # rowers face aft
        bust(face, 0.0, shirt, skin, 'bandana', bool(k), not k)
        for s in (1, -1):
            rod((seat, s * .08, .22), (seat - .25, s * .12, .27), .058, .046, BREECH, root, 10)
            rod((seat - .25, s * .12, .27), (seat - .38, s * .11, .04), .046, .034, BREECH, root, 10)
            ball(.047, (seat - .25, s * .12, .27), BREECH, root)
            box((.14, .08, .06), (seat - .4, s * .11, .03), BLACK, root, bevel=.02)
        arms = {s: Arm(root, shirt, skin) for s in (1, -1)}
        for f in range(1, END + 1):
            ph = TAU * f / FPS / period
            sweep, dip, lean = .46 * math.cos(ph), -.14 - .16 * math.sin(ph), -.36 * math.cos(ph) + .02
            recover = math.sin(ph) < -.15
            pivot.rotation_euler = (0, lean, 0)
            pivot.keyframe_insert('rotation_euler', frame=f)
            for s in (1, -1):
                e, blade = oars[s]
                rot = Euler((s * dip, 0, -s * sweep), 'XYZ')
                e.rotation_euler = rot
                e.keyframe_insert('rotation_euler', frame=f)
                blade.rotation_euler = (0, TAU / 4 if recover else 0, 0)
                blade.keyframe_insert('rotation_euler', frame=f)
                hand = Vector((xo, s * .52, .36)) + rot.to_matrix() @ Vector((0, -s * .36, 0))
                sh = Vector((seat, 0, .2)) + Euler((0, lean, 0)).to_matrix() @ Vector((0, s * .13, .25))
                arms[s].pose(sh, hand, s, frame=f)
    person(root, (-.86, 0, -.04), NAVY, hat='tricorn', yaw=0, pose='spy', beard=True)
    rod((-1.02, .22, .16), (-1.02, .22, .72), .014, .014, MAST, root)
    lantern(root, (-1.02, .22, .72), 6, .8)
    H.foam(FOAM, 2.2, .16)
    return root


# ------------------------------------------------------------------ cannon fire
def smoke_material(i):
    m = bpy.data.materials.new(f'smoke{i}')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.remove(nt.nodes['Principled BSDF'])
    tc, ln, nz = node(nt, 'ShaderNodeTexCoord'), node(nt, 'ShaderNodeVectorMath', operation='LENGTH'), node(nt, 'ShaderNodeTexNoise')
    nt.links.new(tc.outputs['Object'], ln.inputs[0])
    fall = node(nt, 'ShaderNodeMapRange')
    for idx, v in ((1, .35), (2, 1.0), (3, 1.0), (4, 0.0)):
        fall.inputs[idx].default_value = v
    nt.links.new(ln.outputs['Value'], fall.inputs[0])
    mp = node(nt, 'ShaderNodeMapping')
    mp.inputs['Location'].default_value = (i * 3.1, i * 1.7, i)
    nt.links.new(tc.outputs['Object'], mp.inputs[0])
    nz.inputs['Scale'].default_value, nz.inputs['Detail'].default_value = 2.5, 6
    nz.inputs['Roughness'].default_value = .65
    nt.links.new(mp.outputs[0], nz.inputs['Vector'])
    br = node(nt, 'ShaderNodeMapRange')
    br.inputs[1].default_value, br.inputs[2].default_value = .44, .6
    nt.links.new(nz.outputs['Fac'], br.inputs[0])
    val = node(nt, 'ShaderNodeValue')
    dens = math_node(nt, 'MULTIPLY', math_node(nt, 'MULTIPLY', fall.outputs[0], br.outputs[0]), val.outputs[0])
    vol = node(nt, 'ShaderNodeVolumePrincipled')
    vol.inputs['Color'].default_value = (.93, .88, .82, 1)
    vol.inputs['Anisotropy'].default_value = .35
    nt.links.new(dens, vol.inputs['Density'])
    vol.inputs['Emission Color'].default_value = (.9, .66, .48, 1)
    nt.links.new(math_node(nt, 'MULTIPLY', dens, .055), vol.inputs['Emission Strength'])
    nt.links.new(vol.outputs[0], nt.nodes['Material Output'].inputs['Volume'])
    return m, val.outputs[0]


def key(o, path, f, value):
    setattr(o, path, value)
    o.keyframe_insert(path, frame=f)


def show_between(o, a, b):
    for f, hidden in ((1, True), (a, False), (b, True)):
        if f == 1 and a == 1:
            continue
        key(o, 'hide_render', f, hidden)
        key(o, 'hide_viewport', f, hidden)


FIRE_AT = 30


def broadside(root, guns, side=-1):
    flash = mat('muzzle_flash', (1, .5, .1), .5, emit=(1.0, .42, .07), estr=28)
    core = mat('muzzle_core', (1, .9, .7), .5, emit=(1.0, .8, .45), estr=70)
    smokes = [smoke_material(i) for i in range(4)]
    shots = []
    for i, (gun, p) in enumerate(sorted(guns[side], key=lambda g: -g[1].x)):
        f0 = FIRE_AT + i * 5
        shots.append(f0)
        for f, d in ((f0 - 1, 0), (f0 + 2, .2), (f0 + 26, 0)):
            key(gun, 'location', f, p + Vector((0, -side * d, 0)))
        m = p + Vector((0, side * .45, -.02))
        parts = [ball(.24, m + Vector((0, side * .22, 0)), flash, root, 2, (.8, 1.8, .8)), ball(.14, m + Vector((0, side * .08, 0)), core, root, 2)]
        for q in range(9):
            a = TAU * q / 9 + i
            d = Vector((math.cos(a) * random.uniform(.25, .5), side * random.uniform(.4, 1.0), math.sin(a) * random.uniform(.2, .45)))
            parts.append(rod(m, m + d, .075, .0, flash, root, 6))
        for part in parts:
            show_between(part, f0, f0 + 3)
        light = bpy.data.lights.new('muzzle', 'POINT')
        light.color, light.shadow_soft_size = (1.0, .48, .13), .25
        lo = link(bpy.data.objects.new('muzzle_light', light), root)
        lo.location = m + Vector((0, side * .35, .15))
        for f, e in ((1, 0), (f0 - 1, 0), (f0, 650), (f0 + 3, 110), (f0 + 7, 0)):
            light.energy = e
            light.keyframe_insert('energy', frame=f)
        for j in range(4):
            sm, _ = smokes[(i + j) % 4]
            sm = sm.copy()
            val = next(n for n in sm.node_tree.nodes if n.bl_idname == 'ShaderNodeValue').outputs[0]
            puff = ball(1.0, m, sm, None, 3)
            end = min(END + 1, f0 + 70 + j * 4)
            show_between(puff, f0 + j // 2, end)
            puff.parent = root
            drift = Vector((random.uniform(-.55, .15), side * (.35 + .55 * j), random.uniform(-.02, .22) + .08 * j))
            size = random.uniform(.8, 1.15) * (.62 + .13 * j)
            for k, (df, grow, dens) in enumerate(((0, .14, 22), (5, .5, 14), (16, .8, 7), (38, 1.1, 2.6), (end - f0, 1.35, 0))):
                f = f0 + df
                reach = (0, .7, 1.05, 1.4, 1.7)[k]
                wob = Vector((random.uniform(-.12, .12), random.uniform(-.1, .1), random.uniform(-.08, .1))) * min(1, k)
                key(puff, 'location', f, m + drift * reach + wob + Vector((0, 0, df * .007)))
                key(puff, 'scale', f, (grow * size * random.uniform(.9, 1.2), grow * size, grow * size * random.uniform(.7, .95)))
                key(puff, 'rotation_euler', f, (df * .014 + j, df * .009 * (j + 1), i + j * 2))
                val.default_value = dens
                val.keyframe_insert('default_value', frame=f)
    return shots


# ------------------------------------------------------------------ gulls
def gulls(n=6):
    white = mat('gull', (.75, .74, .7), .7)
    grey = mat('gull_wing', (.22, .23, .26), .7)
    beak = mat('beak', (.8, .4, .03), .5)
    for i in range(n):
        e = empty('gull')
        ball(.085, (0, 0, 0), white, e, 2, (2.0, .8, .8))
        ball(.052, (.18, 0, .04), white, e)
        rod((.21, 0, .035), (.29, 0, .02), .018, .002, beak, e, 6)
        mesh('tail', [(-.13, 0, .01), (-.27, .07, .02), (-.27, -.07, .02)], [(0, 1, 2)], white, parent=e)
        wings = []
        for s in (1, -1):
            w = empty('wing', (0, s * .05, .03), e)
            mesh('wing_in', [(.09, 0, 0), (-.08, 0, 0), (-.08, s * .25, .02), (.07, s * .25, .02)], [(0, 1, 2, 3)], white, parent=w)
            mesh('wing_tip', [(.07, s * .25, .02), (-.08, s * .25, .02), (-.12, s * .52, .0), (-.04, s * .5, .0)], [(0, 1, 2, 3)], grey, parent=w)
            wings.append(w)
        r, z = 2.6 + i * .55, 6.1 + random.uniform(-.8, 1.4)
        spd, ph = random.uniform(.35, .55), TAU * i / n + random.random()
        for f in range(1, END + 1):
            t = f / FPS
            a = ph + spd * t
            e.location = (r * math.cos(a) * 1.25 + .5, r * math.sin(a), z + .25 * math.sin(t * 1.3 + i))
            e.rotation_euler = (-.25, .06 * math.sin(t * 2 + i), a + TAU / 4)
            e.keyframe_insert('location', frame=f)
            e.keyframe_insert('rotation_euler', frame=f)
            amp = .65 * max(.12, min(1, .6 + math.sin(t * .9 + i * 2)))
            flap = amp * math.sin(TAU * 2.4 * t + i * 1.7)
            for s, w in zip((1, -1), wings):
                w.rotation_euler = (s * flap, 0, 0)
                w.keyframe_insert('rotation_euler', frame=f)


# ------------------------------------------------------------------ sea, sky, light
SEA_TILE, REPEAT = 48.0, 3


def sea():
    water = mat('water', (.004, .035, .05), .07)
    nt = water.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['IOR'].default_value = 1.33
    geo, sep = node(nt, 'ShaderNodeNewGeometry'), node(nt, 'ShaderNodeSeparateXYZ')
    nt.links.new(geo.outputs['Position'], sep.inputs[0])
    crest = node(nt, 'ShaderNodeMapRange')
    crest.inputs[1].default_value, crest.inputs[2].default_value = -.05, .4
    nt.links.new(sep.outputs['Z'], crest.inputs[0])
    col = mix_color(nt, crest.outputs[0], (.003, .028, .045), (.012, .15, .13))
    at = node(nt, 'ShaderNodeAttribute', attribute_name='foam')
    nz = node(nt, 'ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value, nz.inputs['Detail'].default_value = 5.0, 5
    nt.links.new(geo.outputs['Position'], nz.inputs['Vector'])
    mr = node(nt, 'ShaderNodeMapRange')
    mr.inputs[1].default_value, mr.inputs[2].default_value = .48, .66
    nt.links.new(nz.outputs['Fac'], mr.inputs[0])
    foam = node(nt, 'ShaderNodeMapRange')
    foam.inputs[1].default_value, foam.inputs[2].default_value = .08, .75
    nt.links.new(at.outputs['Fac'], foam.inputs[0])
    ff = math_node(nt, 'MULTIPLY', foam.outputs[0], mr.outputs[0])
    nt.links.new(mix_color(nt, ff, col, (.7, .74, .76)), b.inputs['Base Color'])
    rr = node(nt, 'ShaderNodeMapRange')
    rr.inputs[3].default_value, rr.inputs[4].default_value = .07, .75
    nt.links.new(ff, rr.inputs[0])
    nt.links.new(rr.outputs[0], b.inputs['Roughness'])
    rip = node(nt, 'ShaderNodeTexNoise')
    rip.inputs['Scale'].default_value, rip.inputs['Detail'].default_value = 1.7, 3
    mp = node(nt, 'ShaderNodeMapping')
    nt.links.new(geo.outputs['Position'], mp.inputs[0])
    nt.links.new(mp.outputs[0], rip.inputs['Vector'])
    for f in (1, END):
        mp.inputs['Location'].default_value = (f / FPS * .35, f / FPS * .2, f / FPS * .15)
        mp.inputs['Location'].keyframe_insert('default_value', frame=f)
    bump = node(nt, 'ShaderNodeBump')
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = .28, .16
    nt.links.new(rip.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs[0], b.inputs['Normal'])

    me = bpy.data.meshes.new('sea')
    me.materials.append(water)
    o = link(bpy.data.objects.new('sea', me))
    m = o.modifiers.new('ocean', 'OCEAN')
    m.geometry_mode, m.spatial_size, m.size = 'GENERATE', int(SEA_TILE), 1.0
    m.resolution = m.viewport_resolution = 14
    m.repeat_x = m.repeat_y = REPEAT
    m.wave_scale, m.wave_scale_min, m.choppiness, m.wind_velocity, m.random_seed = .62, .02, .95, 8.5, 4
    m.use_foam, m.foam_layer_name, m.foam_coverage = True, 'foam', 0.05
    for f in range(1, END + 1):
        m.time = 1.0 + f / FPS
        o.keyframe_insert('modifiers["ocean"].time', frame=f)
    o.location = (-SEA_TILE * (REPEAT - 1) / 2, -SEA_TILE * (REPEAT - 1) / 2, 0)
    far = water.copy()
    far.name = 'far_water'
    ft = far.node_tree
    fb = ft.nodes['Principled BSDF']
    swell = node(ft, 'ShaderNodeTexNoise')
    swell.inputs['Scale'].default_value, swell.inputs['Detail'].default_value = .28, 3
    fg = node(ft, 'ShaderNodeNewGeometry')
    ft.links.new(fg.outputs['Position'], swell.inputs['Vector'])
    fbump = node(ft, 'ShaderNodeBump')
    fbump.inputs['Strength'].default_value, fbump.inputs['Distance'].default_value = .5, 1.4
    ft.links.new(swell.outputs['Fac'], fbump.inputs['Height'])
    ft.links.new(fb.inputs['Normal'].links[0].from_socket, fbump.inputs['Normal'])
    ft.links.new(fbump.outputs[0], fb.inputs['Normal'])
    R, r = 1500, SEA_TILE * REPEAT / 2 - 1
    V = [(x, y, -.25) for x, y in ((-R, -R), (R, -R), (R, R), (-R, R), (-r, -r), (r, -r), (r, r), (-r, r))]
    mesh('horizon', V, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], far)
    return o


def direction(az, el):
    az, el = math.radians(az), math.radians(el)
    return Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))


SLOOP_X, SLOOP_Y, SLOOP_V = -9.0, 8.5, .5
SUN_DIR = direction(48, 13)


def sky():
    w = bpy.data.worlds.new('sky')
    SC.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes['Background']
    tc, sep = node(nt, 'ShaderNodeTexCoord'), node(nt, 'ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    grad = node(nt, 'ShaderNodeValToRGB')
    els = grad.color_ramp.elements
    stops = [(0.0, (1.0, .46, .17)), (.06, (.9, .42, .25)), (.16, (.5, .33, .42)), (.34, (.16, .24, .45)), (1.0, (.025, .07, .22))]
    els[0].position, els[0].color = stops[0][0], (*stops[0][1], 1)
    els[1].position, els[1].color = stops[-1][0], (*stops[-1][1], 1)
    for pos, c in stops[1:-1]:
        e = els.new(pos)
        e.color = (*c, 1)
    nt.links.new(sep.outputs['Z'], grad.inputs[0])
    mp, nz = node(nt, 'ShaderNodeMapping'), node(nt, 'ShaderNodeTexNoise')
    mp.inputs['Scale'].default_value = (1.6, 1.6, 7.5)
    nt.links.new(tc.outputs['Generated'], mp.inputs[0])
    nz.inputs['Scale'].default_value, nz.inputs['Detail'].default_value = 1.6, 7
    nz.inputs['Roughness'].default_value = .62
    nt.links.new(mp.outputs[0], nz.inputs['Vector'])
    cm = node(nt, 'ShaderNodeMapRange')
    cm.inputs[1].default_value, cm.inputs[2].default_value = .5, .7
    nt.links.new(nz.outputs['Fac'], cm.inputs[0])
    band = node(nt, 'ShaderNodeMapRange')
    band.inputs[1].default_value, band.inputs[2].default_value = .02, .1
    nt.links.new(sep.outputs['Z'], band.inputs[0])
    col = mix_color(nt, math_node(nt, 'MULTIPLY', cm.outputs[0], band.outputs[0]), grad.outputs[0], (1.0, .55, .36))
    dot = node(nt, 'ShaderNodeVectorMath', operation='DOT_PRODUCT')
    nt.links.new(tc.outputs['Generated'], dot.inputs[0])
    dot.inputs[1].default_value = SUN_DIR
    d = math_node(nt, 'MAXIMUM', dot.outputs['Value'], 0)
    glow = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', math_node(nt, 'POWER', d, 2500), 26), math_node(nt, 'MULTIPLY', math_node(nt, 'POWER', d, 30), .8))
    sunc = node(nt, 'ShaderNodeVectorMath', operation='SCALE')
    sunc.inputs[0].default_value = (1.0, .6, .25)
    nt.links.new(glow, sunc.inputs['Scale'])
    add = node(nt, 'ShaderNodeVectorMath', operation='ADD')
    nt.links.new(col, add.inputs[0])
    nt.links.new(sunc.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.0
    for name, direc, energy, color, angle in (('sun', SUN_DIR, 4.2, (1.0, .62, .32), 1.5), ('fill', direction(-62, 34), 1.5, (.62, .74, 1.0), 20), ('key', direction(-5, 22), 1.6, (1.0, .74, .48), 4)):
        L = bpy.data.lights.new(name, 'SUN')
        L.energy, L.color, L.angle = energy, color, math.radians(angle)
        lo = link(bpy.data.objects.new(name, L))
        lo.rotation_mode = 'QUATERNION'
        lo.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(direc)


# ------------------------------------------------------------------ camera and motion
def ease(k):
    return k * k * (3 - 2 * k)


def camera():
    cam = bpy.data.cameras.new('cam')
    cam.clip_end = 4000
    co = link(bpy.data.objects.new('cam', cam))
    SC.camera = co
    tgt = empty('target')
    c = co.constraints.new('TRACK_TO')
    c.target, c.track_axis, c.up_axis = tgt, 'TRACK_NEGATIVE_Z', 'UP_Y'
    for f in range(1, END + 1):
        if f < SHOT_B:
            k = (f - 1) / (SHOT_B - 2)
            k = .5 * k + .5 * ease(k)
            az, r = math.radians(-56 - 50 * k), 21.0 - 3.0 * math.sin(math.pi * k)
            pos = (math.cos(az) * r, math.sin(az) * r, 2.4 + 1.3 * k)
            look, lens = (.55, 0, 3.1), 46
        elif f < SHOT_C:
            k = ease((f - SHOT_B) / (SHOT_C - 1 - SHOT_B))
            x = SLOOP_X + SLOOP_V * f / FPS
            pos = (x - 7.6 + 1.6 * k, SLOOP_Y + 5.6 + .5 * k, 2.5 - .9 * k)
            look, lens = (x + .5, SLOOP_Y - .2, 1.9), 42
        else:
            k = ease((f - SHOT_C) / (END - SHOT_C))
            x = ROW_X + ROW_V * f / FPS
            pos = (x + 4.3 - 2.3 * k, ROW_Y - 3.6 - .2 * k, 1.45 + .45 * k)
            look, lens = (x - .25, ROW_Y + .2, .5), 52
        co.location, tgt.location, cam.lens = pos, look, lens
        co.keyframe_insert('location', frame=f)
        tgt.keyframe_insert('location', frame=f)
        cam.keyframe_insert('lens', frame=f)


def float_boats(ocean, fleet, shots):
    state = {}
    ox, oy = ocean.location.x, ocean.location.y
    for f in range(1, END + 1):
        SC.frame_set(f)
        bvh = BVHTree.FromObject(ocean, bpy.context.evaluated_depsgraph_get())

        def height(x, y):
            hit = bvh.ray_cast(Vector((x - ox, y - oy, 20)), Vector((0, 0, -1)))
            return hit[0].z if hit[0] else 0.0
        for n, (root, x, y, yaw, L, B, v, sink, heel) in enumerate(fleet):
            px = x + v * f / FPS
            c, s = math.cos(yaw), math.sin(yaw)

            def at(dx, dy):
                return height(px + dx * c - dy * s, y + dx * s + dy * c)
            bow = [at(L * .36, d) for d in (-B * .3, 0, B * .3)]
            aft = [at(-L * .36, d) for d in (-B * .3, 0, B * .3)]
            port = [at(d, B * .45) for d in (-L * .2, 0, L * .2)]
            star = [at(d, -B * .45) for d in (-L * .2, 0, L * .2)]
            mb, ma, mp, ms = (sum(q) / 3 for q in (bow, aft, port, star))
            now = [(mb + ma + mp + ms) / 4 - sink, math.atan2(ma - mb, L * .72) * .8, math.atan2(mp - ms, B * .9) * .55]
            prev = state.get(n, now)
            cur = [p + (q - p) * .3 for p, q in zip(prev, now)]
            state[n] = cur
            kick = 0.0
            if n == 0:
                for f0 in shots:
                    if f >= f0:
                        kick -= .02 * math.exp(-(f - f0) / 16) * math.sin((f - f0) / 4.5)
            root.location = (px, y, cur[0])
            root.rotation_euler = (heel + cur[2] + kick, cur[1], yaw)
            root.keyframe_insert('location', frame=f)
            root.keyframe_insert('rotation_euler', frame=f)


# ------------------------------------------------------------------ build
def build(path):
    t = time.time()
    ocean = sea()
    sky()
    g_root, _, guns = galleon()
    s_root = sloop()
    r_root = rowboat()
    shots = broadside(g_root, guns)
    gulls()
    camera()
    fleet = [  # root, x, y, yaw, length, beam, speed, sink, heel
        (g_root, 0, 0, 0, 9.0, 2.7, 0, .06, 0),
        (s_root, SLOOP_X, SLOOP_Y, 0, 4.2, 1.4, SLOOP_V, .02, .13),
        (r_root, ROW_X, ROW_Y, 0, 2.3, 1.05, ROW_V, -.015, 0),
    ]
    float_boats(ocean, fleet, shots)
    SC.frame_set(1)
    r = SC.render
    r.engine, r.resolution_x, r.resolution_y, r.use_persistent_data = 'CYCLES', 960, 540, True
    c = SC.cycles
    c.device, c.samples, c.use_adaptive_sampling, c.adaptive_threshold = 'CPU', 24, True, 0.03
    c.use_denoising, c.denoiser = True, 'OPENIMAGEDENOISE'
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces, c.transparent_max_bounces, c.volume_bounces = 4, 2, 3, 3, 8, 0
    c.sample_clamp_indirect, c.blur_glossy = 4.0, 1.0
    c.volume_step_rate, c.volume_max_steps = 1.5, 128
    SC.view_settings.view_transform = 'AgX'
    try:
        SC.view_settings.look = 'AgX - Medium High Contrast'
    except TypeError:
        pass
    SC.view_settings.exposure = 0.15
    r.image_settings.file_format = 'PNG'
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path), compress=True)
    tris = sum(len(p.vertices) - 2 for o in SC.objects if o.type == 'MESH' for p in o.data.polygons)
    print('BUILT', path, 'objects', len(SC.objects), 'tris', tris, 'secs', round(time.time() - t))


if __name__ == '__main__':
    build(sys.argv[2])
