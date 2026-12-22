"""Export the showcase boats (boats.py) as game models: python gameships.py OUT_DIR
Writes fleet.glb (five ship classes) and rowboat.glb (rowing loop)."""
import math, os, sys
import bpy
from mathutils import Vector
OUT = os.path.abspath(sys.argv[1])
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import boats as B
sailf, flagf, rowboat_frames = B.sail, B.flag, 48
B.keys_for = lambda *a, **k: None
B.Hull.foam = lambda *a, **k: None
B.END = rowboat_frames
TEAL = B.mat('teal_paint', (0.01, 0.16, 0.15), 0.45)
YELLOW = B.mat('yellow_paint', (0.75, 0.42, 0.03), 0.45)
CLOTH = {'canvas', 'canvas_patched', 'canvas_emblem', 'jolly_roger', 'pennant'}


# ---------------------------------------------------------------- new classes
def dressing(root, H, stern_windows=4, lamps=(-.45, .45)):
    xb = H.surf(0, 1, 1).x
    for y in [-.4 + .8 * i / max(1, stern_windows - 1) for i in range(stern_windows)]:
        B.window(root, (xb - .015, y, H.h(0) + .14), (0, 0, 0), .14, .18)
    for y in lamps:
        B.rod((xb, y, H.h(0) + .2), (xb, y, H.h(0) + .5), .024, .02, B.WOODD, root)
        B.lantern(root, (xb, y, H.h(0) + .48), 5, 1.0)


def guns(root, H, n, t0, t1):
    for s in (1, -1):
        for i in range(n):
            t = t0 + (t1 - t0) * i / (n - 1)
            p = H.surf(t, .765, s)
            B.box((.3, .05, .27), p + Vector((0, s * .005, 0)), B.GOLD, root, bevel=.012)
            B.box((.23, .07, .2), p + Vector((0, s * .01, 0)), B.BLACK, root)
            B.rod(p + Vector((0, -s * .2, -.02)), p + Vector((0, s * .34, -.02)), .062, .045, B.IRON, root)
            B.empty(f'muzzle{"p" if s > 0 else "s"}{i}', p + Vector((0, s * .38, -.02)), root)


def square_mast(root, H, mx, low, head, sails, drop):
    deck = H.deck_z(mx, drop) - .1
    B.rod((mx, 0, deck), (mx, 0, low + .15), .105, .078, B.MAST, root)
    B.rod((mx + .02, 0, low - .1), (mx + .02, 0, head), .064, .032, B.MAST, root)
    B.ball(.055, (mx + .02, 0, head + .03), B.GOLD, root)
    B.rod((mx, 0, low), (mx, 0, low + .06), .26, .28, B.WOOD, root, 14)
    rig = []
    for yt, yf, w, belly, m in sails:
        br = math.radians(-22)
        piv = B.empty('yard', (mx, 0, 0), root, (0, 0, br))
        for s in (-1, 1):
            B.rod((.13, 0, yt), (.13, s * (w / 2 + .1), yt), .052, .026, B.MAST, piv, 8)
        sailf(piv, (.16, -w / 2, yt - .04), (.16, w / 2, yt - .04), (.23, -w / 2 * .96, yf), (.23, w / 2 * .96, yf),
              (belly, 0, 0), m, arc=(yt - yf) * .14, nu=14, nv=10)
        for s in (-1, 1):
            turn = lambda x, y, z: Vector((mx + (x - mx) * math.cos(br) - y * math.sin(br), (x - mx) * math.sin(br) + y * math.cos(br), z))
            rig.append([turn(mx + .23, s * w / 2 * .96, yf), Vector((mx - .45, s * max(w * .4, .7), yf - .55))])
    t = H.t_of(mx)
    for s in (-1, 1):
        feet = [H.surf(t - .014 - .032 * i, 1.0, s) for i in range(3)]
        top = Vector((mx - .03, s * .08, low))
        rig += [[f, top] for f in feet]
        rig += [[f.lerp(top, k / 9) for f in feet] for k in range(1, 8)]
    return rig


def gaff_mast(root, H, mx, top, boom, material, drop):
    deck = H.deck_z(mx, drop) - .1
    B.rod((mx, 0, deck), (mx, 0, top), .072, .034, B.MAST, root)
    B.ball(.045, (mx, 0, top + .02), B.GOLD, root)
    throat, peak = Vector((mx - .05, 0, top * .68)), Vector((mx - .05 - boom * .7, -.38, top * .9))
    tack, clew = Vector((mx - .05, 0, deck + .75)), Vector((mx - .05 - boom, -.55, deck + .85))
    B.rod(tack, clew, .042, .032, B.MAST, root)
    B.rod(throat, peak, .038, .024, B.MAST, root)
    sailf(root, throat, peak, tack, clew, (0, -.36, 0), material, nu=14, nv=12)
    return [[Vector((mx, 0, top - .05)), peak], [clew, H.surf(.05, 1, -1)],
            [Vector((mx, 0, top - .4)), H.surf(H.t_of(mx) - .05, 1, 1)], [Vector((mx, 0, top - .4)), H.surf(H.t_of(mx) - .05, 1, -1)]]


def bowsprit(root, H, tip, jibs, material):
    L = H.L
    B.rod((L / 2 - .8, 0, H.h(.9) - .2), tip, .09, .035, B.MAST, root)
    rig = []
    for head_x, head_z, foot_x, foot_z in jibs:
        sailf(root, (head_x, 0, head_z), (head_x, 0, head_z), tip + Vector((-.15, 0, -.03)), (foot_x, -.14, foot_z), (0, -.24, 0), material, nu=10, nv=10)
        rig.append([Vector((head_x, 0, head_z + .1)), tip])
    return rig


def colours(root, x, z, pennant_mat, black=True):
    B.rod((x, 0, z - .1), (x, 0, z + .75), .02, .016, B.MAST, root)
    if black:
        flagf(root, (x, 0, z + .73), 1.05, .66, B.FLAG)
    else:
        flagf(root, (x, 0, z + .73), 1.0, .22, pennant_mat, .1, 2.4, taper=.85)


def frigate():
    root = B.empty('frigate')
    H = B.Hull(root, 8.2, [0, .12, .3, .5, .68, .82, .93, 1.0], [.8, 1.0, 1.13, 1.17, 1.1, .86, .48, .02],
               [1.42, 1.2, .96, .86, .86, .96, 1.14, 1.36], [-.2, -.5, -.64, -.66, -.64, -.55, -.33, .22],
               [(.55, B.TAR), (.69, B.BLACK), (.85, YELLOW), (.95, B.BLACK), (1, B.WOODD)], .5, .34)
    H.deck(.24)
    for u, r, m, o in ((.69, .035, B.GOLD, 1.012), (.85, .035, B.GOLD, 1.012), (1.0, .05, B.WOODD, 1.0)):
        H.rail(u, r, m, o)
    H.castle(0.0, .2, .34, .92, B.BLACK)
    dressing(root, H, 5, (-.4, .4))
    guns(root, H, 6, .24, .72)
    dk = .24
    rig = square_mast(root, H, 1.7, 3.3, 5.8, [(3.05, 1.6, 3.0, .5, B.CANVAS), (4.55, 3.42, 2.3, .4, B.CANVAS2), (5.55, 4.8, 1.6, .26, B.CANVAS)], dk)
    rig += square_mast(root, H, -.9, 3.5, 6.2, [(3.25, 1.55, 3.3, .54, B.CANVAS2), (4.8, 3.62, 2.55, .42, B.CANVAS), (5.9, 5.05, 1.75, .28, B.CANVAS)], dk)
    rig += gaff_mast(root, H, -2.75, 3.6, 1.6, B.CANVAS, dk)
    tip = Vector((5.7, 0, 2.25))
    rig += bowsprit(root, H, tip, [(1.75, 5.0, 2.7, 1.75), (1.75, 3.9, 2.3, 1.6)], B.CANVAS)
    rig += [[Vector((-.9, 0, 6.15)), Vector((1.7, 0, 3.0))], [Vector((-.9, 0, 6.15)), Vector((-2.75, 0, 3.6))]]
    B.ropes(root, rig)
    colours(root, -.88, 6.2, B.PENNANT)
    colours(root, 1.72, 5.8, B.BLUE, False)
    B.person(root, (-2.2, .25, H.deck_z(-2.2, dk)), B.NAVY, hat='tricorn', pose='wheel', beard=True, sway=False)
    B.person(root, (.4, -.5, H.deck_z(.4, dk)), B.CREAM, B.SKIN2, yaw=-1.4, pose='haul')
    B.person(root, (2.7, .3, H.deck_z(2.7, dk)), B.CRIMSON, yaw=.5, pose='point')
    for x, y in ((1.0, .6), (-1.6, -.65), (-1.82, -.55)):
        B.barrel(root, (x, y, H.deck_z(x, dk)))


def brig():
    root = B.empty('brig')
    H = B.Hull(root, 6.2, [0, .12, .3, .5, .68, .82, .93, 1.0], [.7, .9, 1.01, 1.03, .97, .76, .42, .02],
               [1.28, 1.08, .86, .77, .78, .88, 1.04, 1.24], [-.18, -.44, -.56, -.58, -.56, -.48, -.29, .2],
               [(.55, B.TAR), (.68, B.WOOD), (.87, TEAL), (.95, B.WOOD), (1, B.WOODD)], .44, .3, 52, 28)
    H.deck(.22)
    for u, r, m, o in ((.68, .03, B.GOLD, 1.012), (.87, .03, B.GOLD, 1.012), (1.0, .048, B.WOODD, 1.0)):
        H.rail(u, r, m, o)
    H.castle(0.0, .2, .3, .92, B.WOOD)
    dressing(root, H, 3, (-.34, .34))
    guns(root, H, 4, .28, .68)
    dk = .22
    rig = square_mast(root, H, 1.05, 2.8, 4.7, [(2.6, 1.4, 2.6, .46, B.CANVAS2), (3.95, 2.9, 1.95, .34, B.CANVAS)], dk)
    rig += square_mast(root, H, -1.05, 3.0, 5.1, [(2.8, 1.5, 2.8, .48, B.EMBLEM), (4.25, 3.1, 2.1, .36, B.CANVAS)], dk)
    rig += gaff_mast(root, H, -1.5, 3.0, 1.5, B.CANVAS2, dk)
    rig += bowsprit(root, H, Vector((4.35, 0, 1.95)), [(1.1, 4.3, 2.0, 1.5)], B.CANVAS)
    rig += [[Vector((-1.05, 0, 5.05)), Vector((1.05, 0, 2.8))]]
    B.ropes(root, rig)
    colours(root, -1.03, 5.1, B.PENNANT)
    B.person(root, (-2.0, .2, H.deck_z(-2.0, dk)), B.NAVY, hat='tricorn', pose='wheel', beard=True, sway=False)
    B.person(root, (.1, -.45, H.deck_z(.1, dk)), B.CRIMSON, B.SKIN2, yaw=-1.4, pose='haul')
    for x, y in ((.3, .55), (1.9, -.4)):
        B.barrel(root, (x, y, H.deck_z(x, dk)))


def schooner():
    root = B.empty('schooner')
    H = B.Hull(root, 5.8, [0, .12, .3, .5, .68, .82, .93, 1.0], [.56, .76, .86, .89, .83, .63, .33, .015],
               [1.0, .84, .63, .56, .57, .67, .85, 1.03], [-.12, -.34, -.46, -.48, -.46, -.38, -.22, .16],
               [(.55, B.TAR), (.7, B.RED), (.9, B.WHITE), (1, B.WOODD)], .5, .28, 52, 26)
    H.deck(.16)
    for u, r, m in ((.555, .022, B.GOLD), (.9, .026, B.GOLD), (1.0, .04, B.WOODD)):
        H.rail(u, r, m)
    dressing(root, H, 3, (0,))
    guns(root, H, 3, .34, .62)
    dk = .16
    rig = gaff_mast(root, H, .9, 4.3, 2.0, B.CANVAS2, dk) + gaff_mast(root, H, -1.25, 4.6, 2.2, B.CANVAS, dk)
    rig += bowsprit(root, H, Vector((4.3, 0, 1.45)), [(.95, 4.0, 2.0, 1.1), (.95, 3.0, 1.55, .95)], B.CANVAS)
    rig += [[Vector((-1.25, 0, 4.55)), Vector((.9, 0, 4.2))]]
    B.ropes(root, rig)
    colours(root, -1.23, 4.65, B.PENNANT, False)
    B.person(root, (-2.3, .1, H.deck_z(-2.3, dk)), B.NAVY, hat='tricorn', pose='wheel', beard=True, sway=False)
    B.person(root, (1.7, .2, H.deck_z(1.7, dk)), B.CREAM, B.SKIN2, yaw=.8, pose='point')
    B.barrel(root, (.1, -.34, H.deck_z(.1, dk)), .12)


# ---------------------------------------------------------------- baking
def family(o):
    out, st = [], [o]
    while st:
        x = st.pop()
        out.append(x)
        st += list(x.children)
    return out


def merge(name, objs, frame_of):
    """Evaluated geometry of objs (curves, bevels) in frame_of space, with UVs."""
    dg = bpy.context.evaluated_depsgraph_get()
    inv = frame_of.matrix_world.inverted()
    V, F, FM, SM, UV, mats = [], [], [], [], [], []
    for ob in objs:
        eo = ob.evaluated_get(dg)
        me = eo.to_mesh()
        M = inv @ eo.matrix_world
        N = M.to_3x3().inverted_safe().transposed()
        base = len(V)
        co = [M @ v.co for v in me.vertices]
        V += co
        uvl = me.uv_layers.active
        for p in me.polygons:
            m = me.materials[p.material_index].original  # evaluated copies die with the depsgraph
            if m not in mats:
                mats.append(m)
            F.append([base + i for i in p.vertices])
            FM.append(mats.index(m))
            SM.append(p.use_smooth)
            if m.name in CLOTH and uvl:
                UV += [tuple(uvl.data[i].uv) for i in p.loop_indices]
            else:
                n = N @ p.normal
                a = max(range(3), key=lambda k: abs(n[k]))
                i, j = ((1, 2), (0, 2), (0, 1))[a]
                UV += [(co[v][i] * .5, co[v][j] * .5) for v in p.vertices]
        eo.to_mesh_clear()
    out = bpy.data.meshes.new(name)
    out.from_pydata(V, [], F)
    for m in mats:
        out.materials.append(m)
    out.polygons.foreach_set('material_index', FM)
    out.polygons.foreach_set('use_smooth', SM)
    layer = out.uv_layers.new(name='UVMap')
    layer.data.foreach_set('uv', [c for uv in UV for c in uv])
    out.validate(clean_customdata=False)
    out.update()
    return out


def slim_curves(objs):
    for o in objs:
        if o.type == 'CURVE':
            thin = o.data.bevel_depth < .013
            o.data.bevel_resolution = 0
            o.data.resolution_u = 1
            if thin:
                o.data.bevel_depth *= 1.25


def bake_ship(name, before):
    new = [o for o in bpy.context.scene.collection.objects if o not in before]
    root = next(o for o in new if o.parent is None and o.type == 'EMPTY')
    slim_curves(new)
    bpy.context.view_layer.update()
    geo = [o for o in new if o.type in ('MESH', 'CURVE')]
    muzzles = [(o.name, o.matrix_world.translation.copy()) for o in new if o.name.startswith('muzzle')]
    me = merge(name + '_mesh', geo, root)
    for o in new:
        bpy.data.objects.remove(o)
    ob = B.link(bpy.data.objects.new(name, me))
    for n, p in muzzles:
        B.empty(f'{name}_{n.split(".")[0]}', p, ob)
    print(name, sum(len(p.vertices) - 2 for p in me.polygons), 'tris')
    return ob


def build(name, fn):
    before = set(bpy.context.scene.collection.objects)
    r = fn()
    if name == 'galleon':
        root, H, gun = r
        for s in (1, -1):
            for i, (g, p) in enumerate(gun[s]):
                B.empty(f'muzzle{"p" if s > 0 else "s"}{i}', p + Vector((0, s * .42, -.02)), root)
    if name == 'sloop':
        for s in (1, -1):
            B.empty(f'muzzle{"p" if s > 0 else "s"}0', (-.2, s * .8, .55), r)
    return bake_ship(name, before)


def export(path, anim=False):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_image_format='NONE',
                              export_lights=False, export_cameras=False, export_animations=anim,
                              **({'export_animation_mode': 'SCENE'} if anim else {}))
    print(path, os.path.getsize(path) // 1024, 'KB')


for name, fn in (('galleon', B.galleon), ('frigate', frigate), ('brig', brig), ('schooner', schooner), ('sloop', B.sloop)):
    build(name, fn)
export(os.path.join(OUT, 'fleet.glb'))

# ---------------------------------------------------------------- side-view icons for the fleet list
def icons():
    sc = bpy.context.scene
    ships = [bpy.data.objects[n] for n in ('galleon', 'frigate', 'brig', 'schooner', 'sloop')]
    cam = B.link(bpy.data.objects.new('iconcam', bpy.data.cameras.new('iconcam')))
    cam.data.type, cam.rotation_euler = 'ORTHO', (math.pi / 2, 0, 0)
    sun = B.link(bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')))
    sun.data.energy, sun.data.color, sun.rotation_euler = 3.5, (1.0, .86, .7), (math.radians(52), 0, math.radians(-28))
    sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes['Background']
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.55, .65, .9, 1), .8
    sc.camera = cam
    sc.render.engine, sc.cycles.samples = 'CYCLES', 20
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = 240, 160
    for ob in ships:
        for o in ships:
            o.hide_render = o is not ob
        xs, zs = [v.co.x for v in ob.data.vertices], [v.co.z for v in ob.data.vertices]
        cx, cz = (min(xs) + max(xs)) / 2, (max(zs) + min(z for z in zs if z > -.2)) / 2
        cam.location = (cx, -40, cz)
        cam.data.ortho_scale = max(max(xs) - min(xs), (max(zs) - cz) * 2 * 1.5) * 1.02
        sc.render.filepath = os.path.join(OUT, f'dock-{ob.name}.png')
        bpy.ops.render.render(write_still=True)


icons()

# ---------------------------------------------------------------- rowboat: keep the moving parts
for o in list(bpy.context.scene.collection.objects):
    bpy.data.objects.remove(o)
sc = bpy.context.scene
sc.frame_start, sc.frame_end, sc.render.fps = 1, rowboat_frames, 24
root = B.rowboat()
sc.frame_set(1)
objs = family(root)
slim_curves(objs)
bpy.context.view_layer.update()
moving = lambda o: o.animation_data and o.animation_data.action
groups = {}
for o in objs:
    if o.type not in ('MESH', 'CURVE'):
        continue
    a = o
    while a is not root and not moving(a):
        a = a.parent
    groups.setdefault(a, []).append(o)
baked = [(a, merge(f'part{i}', g, a)) for i, (a, g) in enumerate(groups.items())]
for i, (a, me) in enumerate(baked):
    if a.type == 'EMPTY':
        B.link(bpy.data.objects.new(f'part{i}', me), a)
for a, me in baked:
    if a.type != 'EMPTY':
        a_new = B.link(bpy.data.objects.new(a.name + '_b', me), a)
for o in objs:
    if o.type in ('MESH', 'CURVE') and not moving(o):
        bpy.data.objects.remove(o)
    elif o.type == 'MESH' and moving(o):
        o.data = bpy.data.meshes.new('none')
    elif o.type == 'LIGHT':
        bpy.data.objects.remove(o)
export(os.path.join(OUT, 'rowboat.glb'), True)
