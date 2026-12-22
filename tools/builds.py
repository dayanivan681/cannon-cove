"""Packs the 3D Builds ships (Cuervo Negro, Claude, Sirena, Gaviota, Colibri) into models/builds.js for the game.

usage: builds.py OUT.js  NAME=export_dir,build_log,parts_dir ...
export_dir holds the design without sails, flag and stand (its preview.mesh.txt carries the colors),
build_log is that build's output (real sizes in mm), parts_dir holds the sail .part.txt files.
Units stay in mm (x toward the bow, z up); the game scales and animates them.
"""
import base64, gzip, json, re, struct, sys
import numpy as np

# per ship: waterline height, hull stations (x, half-beam, wale height) for the shot origins, flag, sails
SHIPS = {
    'cuervo': dict(wl=22, hull=[(-60, 33, 28), (-35, 34, 27), (-10, 34, 27), (15, 33, 27.5), (40, 32, 28), (65, 29, 30)],
                   flag=dict(x=(-11.2, 25), z=(207.5, 229), notch=5), sails=['vela_mayor', 'vela_gavia_mayor', 'vela_juanete_mayor', 'vela_trinquete',
                   'vela_velacho', 'vela_juanete_proa', 'vela_sobremesana', 'foque', 'trinquetilla', 'vela_latina'], cloth='#3b3d46'),
    'claude': dict(wl=26, hull=[(-60, 36, 28), (-35, 38, 26), (-10, 38, 25), (15, 38, 25), (40, 36, 26), (68, 33, 27)],
                   flag=dict(x=(7, 48), z=(209, 235), notch=5), sails=['vela_mayor', 'vela_gavia_mayor', 'vela_trinquete', 'vela_gavia_trinquete',
                   'vela_mesana', 'vela_cebadera'], cloth='#f0e3c0', rose='vela_mayor'),
    # these three keep each sail's own color and fly their own flag
    'sirena': dict(wl=18, hull=[(-55, 27, 27), (-32, 29, 25), (-8, 29.5, 24), (16, 28.5, 24), (40, 27.5, 24), (60, 24, 27)],
                   flag=dict(x=(-21.35, 11.65), z=(196.5, 210.5), notch=5, color='#1f6169', emblem='star', ink='#e0b85a'),
                   sails=['sirena_vela_trinquete', 'sirena_vela_velacho', 'sirena_vela_juanete', 'sirena_vela_cangreja',
                          'sirena_escandalosa', 'sirena_foque', 'sirena_trinquetilla']),
    'gaviota': dict(wl=16, hull=[(-60, 23, 23), (-36, 25, 22), (-10, 26, 21), (16, 25, 21), (40, 24, 21), (64, 19, 24)],
                    flag=dict(x=(-37.06, -7.06), z=(181.5, 194.5), notch=5, color='#efe9d8', emblem='gull', ink='#24364f'),
                    sails=['gaviota_vela_trinquete', 'gaviota_vela_mayor', 'gaviota_escandalosa', 'gaviota_foque', 'gaviota_trinquetilla']),
    'colibri': dict(wl=15, hull=[(-38, 23, 22), (-20, 24.5, 20), (-2, 24.5, 20), (16, 24, 20), (34, 20, 21)],
                    flag=dict(x=(1.8, 28.8), z=(164, 175), notch=0, color='#b8352b', point=1),
                    sails=['colibri_vela_mayor_%d' % i for i in range(1, 6)] + ['colibri_foque']),
}

def preview(path):
    """color -> (vertices, triangles) from a 3D Builds preview mesh."""
    d = json.loads(gzip.decompress(base64.b64decode(open(path).read().split(',', 1)[1])))
    out = {}
    for e in d:
        P = np.cumsum(np.array(e['points'], float).reshape(-1, 3), axis=0)
        I = np.cumsum(np.array(e['corners'])).reshape(-1, 3)
        for c in e['copies']:
            M = np.array(c['matrix'], float).reshape(4, 4).T
            V = (np.c_[P, np.ones(len(P))] @ M.T)[:, :3]
            v, i = out.setdefault('#%06x' % c['color'], ([], []))
            i.append(I + sum(map(len, v)))
            v.append(V)
    return {k: (np.vstack(v), np.vstack(i)) for k, (v, i) in out.items()}

def real_box(log):
    B = np.array([[float(x) for x in m] for m in re.findall(r'about x ([-\d.]+)\.\.([-\d.]+), y ([-\d.]+)\.\.([-\d.]+), z ([-\d.]+)\.\.([-\d.]+)', open(log).read())])
    return B[:, ::2].min(0), B[:, 1::2].max(0)

out, blob = {}, bytearray()
def put(arr):
    while len(blob) % 4: blob.append(0)
    at = len(blob); blob.extend(arr.tobytes()); return at

for spec in sys.argv[2:]:
    name, paths = spec.split('=')
    export, log, parts = paths.split(',')
    S = SHIPS[name]
    mesh = preview(export + '/preview.mesh.txt')
    lo, hi = real_box(log)
    A = np.vstack([v for v, _ in mesh.values()])
    k = (A.max(0) - A.min(0)) / (hi - lo)
    assert k.max() / k.min() < 1.01, k          # one scale on all three axes
    meshes = []
    for color, (v, i) in mesh.items():
        q = np.round(((v - A.min(0)) / k.mean() + lo) * 100).astype(np.int32)
        q, back = np.unique(q, axis=0, return_inverse=True)
        i = back.ravel()[i]
        i = i[(i[:, 0] != i[:, 1]) & (i[:, 1] != i[:, 2]) & (i[:, 0] != i[:, 2])]
        wide = len(q) > 65535
        meshes.append(dict(c=color, nv=len(q), v=put(q.astype(np.int16)), ni=i.size, i=put(i.astype(np.uint32 if wide else np.uint16)), w=int(wide)))
    sails = []
    for s in S['sails']:
        text = open(f'{parts}/{s}.part.txt').read()
        curves = [json.loads(m) for m in re.findall(r'let v\w* = (\[\[.*\]\])', text)]
        sail = dict(curves=curves, rose=int(s == S.get('rose')))
        if 'cloth' not in S: sail['c'] = re.search(r'^  color "(#[0-9a-f]{6})"', text, re.M)[1]
        sails.append(sail)
    muzzles = [[x, side * (w + 1), z] for x, w, z in S['hull'] for side in (1, -1)]
    out[name] = dict(wl=S['wl'], lo=lo.tolist(), hi=hi.tolist(), meshes=meshes, sails=sails, cloth=S.get('cloth'), flag=S['flag'], muzzles=muzzles)
    print(name, sum(m['ni'] for m in meshes) // 3, 'triangles', len(sails), 'sails', {m['c']: m['ni'] // 3 for m in meshes})

head = json.dumps(out, separators=(',', ':')).encode()
head += b' ' * (-(4 + len(head)) % 4)
data = struct.pack('<I', len(head)) + head + bytes(blob)
open(sys.argv[1], 'w').write('window.__buildsBIN="' + base64.b64encode(data).decode() + '";\n')
print(len(data) // 1024, 'KB binary')
