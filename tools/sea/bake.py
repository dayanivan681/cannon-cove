"""Bakes the sea tile into the two pictures that the game's water is made of.

The tile is sculpted in 3D Builds: olas.part is the blue water, espuma.part the white curls of foam that rise through it.
Both repeat seamlessly every 160 mm. Export each as STL, then:  python bake.py olas.stl espuma.stl ../../art
"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

SIZE, N = 160., 1024
STEP = SIZE / N


def top(path):
    """Height of the highest surface over each texel, drawn triangle by triangle."""
    raw = open(path, 'rb').read()
    count = int(np.frombuffer(raw, '<u4', 1, 80)[0])
    v = np.frombuffer(raw, np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]), count, 84)['v'].astype(float)
    a, b, c = v[:, 0], v[:, 1], v[:, 2]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    up, z = area > 1e-9, np.full((N, N), -1.)
    for p, q, r, w in zip(a[up], b[up], c[up], area[up]):
        lo, hi = np.minimum(np.minimum(p, q), r), np.maximum(np.maximum(p, q), r)
        i0, j0 = np.maximum(np.ceil(lo[:2] / STEP - .5).astype(int), 0)
        i1, j1 = np.minimum(np.floor(hi[:2] / STEP - .5).astype(int), N - 1)
        if i1 < i0 or j1 < j0:
            continue
        x, y = np.meshgrid((np.arange(i0, i1 + 1) + .5) * STEP, (np.arange(j0, j1 + 1) + .5) * STEP)
        s = ((x - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (y - p[1])) / w
        t = ((q[0] - p[0]) * (y - p[1]) - (x - p[0]) * (q[1] - p[1])) / w
        inside = (s >= -1e-6) & (t >= -1e-6) & (s + t <= 1 + 1e-6)
        height, part = p[2] + s * (q[2] - p[2]) + t * (r[2] - p[2]), z[j0:j1 + 1, i0:i1 + 1]
        part[inside] = np.maximum(part[inside], height[inside])
    return z


water, foam = top(sys.argv[1]), top(sys.argv[2])
curls = foam > 3.5                                   # the white plate itself is 3 mm thick
sea = np.where(water > 3.5, water, np.where(curls, foam - .7, np.nan))      # the curls stand .7 mm proud
nearest = ndimage.distance_transform_edt(np.isnan(np.tile(sea, (3, 3))), return_distances=False, return_indices=True)
sea = np.tile(sea, (3, 3))[tuple(nearest)][N:2 * N, N:2 * N]                # close the gap round each curl
sea = ndimage.gaussian_filter(sea, .55 / STEP, mode='wrap')

shrink = lambda a, n: a.reshape(n, N // n, n, N // n).mean((1, 3))
byte = lambda a: np.clip(127.5 + 127.5 * a, 0, 255).round().astype(np.uint8)
sx = (np.roll(sea, -1, 1) - np.roll(sea, 1, 1)) / (2 * STEP)
sy = (np.roll(sea, -1, 0) - np.roll(sea, 1, 0)) / (2 * STEP)
slope = 2.6 * max(sx.std(), sy.std())
relief = np.dstack([byte(shrink(sx, 256) / slope), byte(shrink(sy, 256) / slope), byte((shrink(sea, 256) - sea.mean()) / (2.6 * sea.std()))])
soft = (shrink(np.clip(ndimage.gaussian_filter(curls.astype(float), .22 / STEP, mode='wrap'), 0, 1), 512) * 255).round().astype(np.uint8)
for name, picture in ('relief', relief), ('foam', np.dstack([soft] * 3)):
    Image.fromarray(picture).save(f'{sys.argv[3]}/sea-{name}.webp', lossless=True, quality=100, method=6, exact=True)
