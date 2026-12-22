"""Cannon Cove soundtrack: an original theme in G minor (6/8) scored for orchestra, choir and big drums."""
import os, sys, itertools, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import *
CH = {'Gm': (7, 3), 'Eb': (3, 4), 'F': (5, 4), 'Dm': (2, 3), 'Bb': (10, 4), 'Cm': (0, 3), 'D': (2, 4), 'G': (7, 4), 'C': (0, 4), 'Ab': (8, 4)}
def pcs(c):
    c = c.split('/')[0]
    if c == 'Dsus': return [2, 7, 9]
    if c == 'F5': return [5, 0, 0]
    r, t = CH[c]; return [r, (r + t) % 12, (r + 7) % 12]
def root(c): return NOTE[c.split('/')[1]] if '/' in c else 2 if c == 'Dsus' else 5 if c == 'F5' else CH[c][0]
def at(pc, lo): return lo + (pc - lo) % 12
def prog(s):
    """'Gm | Eb F' -> [(eighth, length, chord)]"""
    out = []
    for i, bar in enumerate(s.split('|')): w = bar.split(); out += [(i * 6 + k * 6 // len(w), 6 // len(w), c) for k, c in enumerate(w)]
    return out
def tune(s):
    out, x = [], 0
    for bar in s.split('|'):
        w = bar.split()
        for n, d in zip(w[::2], w[1::2]):
            if n != 'r': out.append((x, float(d), midi(n)))
            x += float(d)
    return out
def voices(c, n, lo, hi, prev, top=99):
    p = pcs(c); cand = [m for m in range(lo, hi + 1) if m % 12 in p and m <= top]; best = None
    for v in itertools.combinations(cand, n):
        have = {m % 12 for m in v}; cost = 0 if p[1] in have else 9
        if n > 2 and p[0] not in have: cost += 6
        g = [b - a for a, b in zip(v, v[1:])]; cost += sum(3 for q in g if q < 3) + sum(2 for q in g if q > 9) + (3 if v[0] < 50 and g and g[0] < 7 else 0)
        cost += sum(abs(a - b) for a, b in zip(v, prev)) * .5 if prev else abs(sum(v) / n - (lo + hi) / 2) * .6
        if best is None or cost < best[0]: best = (cost, v)
    return best[1]

class Piece:
    def __init__(s, bars, tempo, tail, lead=.12):
        """tempo(eighth) -> dotted quarters per minute"""
        d = [20 / tempo(i) for i in range(bars * 6)]; s.g = np.concatenate([[0], np.cumsum(d)]) + lead; s.len = s.g[-1] + tail; s.b = {}
    def t(s, bar, x=0.): q = bar * 6 + x; return float(np.interp(q, np.arange(len(s.g)), s.g)) if q <= len(s.g) - 1 else float(s.g[-1] + (q - len(s.g) + 1) * (s.g[-1] - s.g[-2]))
    def bus(s, k, **a):
        if k not in s.b: s.b[k] = Bus(s.len, **a); s.b[k].name = k
        return s.b[k]
    def mel(s, k, inst, bar, notes, tr=0, vel=.8, n=2, att=.07, rel=.09, stac=None, sv=.75, cresc=None, span=None, det=6):
        b = s.b[k]; L = span or (notes[-1][0] + notes[-1][1])
        for x, d, m in notes:
            t0, t1 = s.t(bar, x), s.t(bar, x + d); v = vel * (1. if x % 3 == 0 else .88) * (np.interp(x / L, *zip(*cresc)) if cresc else 1) * rng.uniform(.96, 1.04); v = min(v, 1.)
            b.note(inst, t0, m + tr, (t1 - t0) * .98, v, n=n, att=att, rel=rel, det=det, shape=[(0, .9), (.25, 1), (.8, .92), (1, .8)] if d >= 3 else None)
            if stac: b.note(stac, t0, m + tr, .25, min(1, v * sv * (1.1 if x % 3 == 0 else .9)), n=2, short=True, rel=.12)
    def pad(s, k, inst, bar, pr, n, lo, hi, vel=.6, np_=1, att=.2, rel=.3, shape=None, tops=None, cresc=None):
        b = s.b[k]; prev = None; L = pr[-1][0] + pr[-1][1]
        for x, d, c in pr:
            top = min([m for y, e, m in tops if y < x + d and y + e > x], default=99) - 3 if tops else 99
            prev = voices(c, n, lo, hi, prev, top); v = vel * (np.interp(x / L, *zip(*cresc)) if cresc else 1)
            for i, m in enumerate(prev): b.note(inst, s.t(bar, x), m, s.t(bar, x + d) - s.t(bar, x), v, n=np_, att=att, rel=rel, shape=shape, det=8)
    def bass(s, k, inst, bar, pr, lo, vel=.7, att=.1, rel=.2, n=1, shape=None):
        for x, d, c in pr: s.b[k].note(inst, s.t(bar, x), at(root(c), lo), s.t(bar, x + d) - s.t(bar, x), vel, n=n, att=att, rel=rel, shape=shape)
    def ost(s, k, inst, bar, pr, pat, lo, vel=.7, acc=(1, .62, .7, .92, .62, .72), n=1, cresc=None, rel=.16):
        """repeated short notes: 0 root, 1 third, 2 fifth, 3 octave ..., '.' rest"""
        b = s.b[k]; L = pr[-1][0] + pr[-1][1]
        for x, d, c in pr:
            r = at(root(c), lo); p = sorted((q - r) % 12 for q in pcs(c)); 
            if '/' in c: p = [0] + [q for q in p if q][:2]
            for i in range(d):
                j = (x + i) % 6; w = pat[((x + i) // 6) % len(pat)][j]
                if w == '.': continue
                w = int(w); v = vel * acc[j] * (np.interp((x + i) / L, *zip(*cresc)) if cresc else 1) * rng.uniform(.93, 1.05)
                b.note(inst, s.t(bar, x + i), r + p[w % 3] + 12 * (w // 3), .17, min(1, v), n=n, short=True, rel=rel, jit=.004)
    # ---- drums
    def drums(s, bar, pats, g=0.):
        """rows of steps per bar: L giant drums, M tenor drums, R rim clicks, S snare; X x o loudness"""
        for i, row in enumerate(pats):
            for lane, p in row.items():
                for j, c in enumerate(p):
                    if c == '.': continue
                    getattr(s, 'd' + lane)(s.t(bar + i, j * 6 / len(p)), c, g)
    def dL(s, t, c, g):
        E = 'VSCO 1 Percussion/drums/other/ethnic/giant/'; B = 'VSCO 1 Percussion/drums/bass/'; r = lambda k: int(rng.integers(1, k + 1)); b = s.b['low']
        if c == 'X':
            hit(b, B + f'bdrum_fff_{r(2)}.wav', t, g - 2, 4); hit(b, E + f'mallet/EthnicLargeMallet_hit_ff_{r(2)}.wav', t, g - 1, -2, -.25, jit=.006); hit(b, E + 'mallet/EthnicLargeMallet_hit_f_1.wav', t, g - 1, -4, .3, jit=.008)
            hit(b, f'VSCO 1 Percussion/drums/tenor/tenor_lower/tenor_fff_{r(4)}.wav', t, g - 5, -5, .15, jit=.007); hit(b, E + f'hand/EthnicLargeHand_hit_ff_{r(2)}.wav', t, g + 1, -3, -.4, jit=.008)
        elif c == 'x': hit(b, E + f'hand/EthnicLargeHand_hit_ff_{r(2)}.wav', t, g - 1, -1, -.2, jit=.005); hit(b, E + 'mallet/EthnicLargeMallet_hit_mf_1.wav', t, g + 1, 0, .2, jit=.005); hit(b, E + f'sticks/EthnicLargeSticks_hit_f_{r(2)}.wav', t, g - 3, -2, 0, jit=.005)
        else: hit(b, E + 'hand/EthnicLargeHand_hit_mp_1.wav', t, g + 2, 0, -.2); hit(b, E + f'sticks/EthnicLargeSticks_hit_mf_{r(2)}.wav', t, g - 5, -1, .2, jit=.005)
    def dM(s, t, c, g):
        T = 'VSCO 1 Percussion/drums/tenor/'; r = lambda k: int(rng.integers(1, k + 1)); b = s.b['mid']
        if c == 'X':
            for q, p in ((-3, -.5), (-1.5, .1), (0, .5)): hit(b, T + (f'tenor_higher/tenorH_fff_{r(4)}.wav' if q else f'tenor_lower/tenor_fff_{r(4)}.wav'), t, g - 4, q, p, jit=.007)
        elif c == 'x': hit(b, T + f'tenor_higher/tenorH_ff_{r(2)}.wav', t, g - 4.5, -2, -.35, jit=.005); hit(b, T + f'tenor_lower/tenor_ff_{r(2)}.wav', t, g - 3, 0, .35, jit=.005)
        else: hit(b, T + 'tenor_higher/tenorH_mf_1.wav', t, g - 1, -1 + rng.uniform(-.3, .3), .3 - .6 * rng.random(), jit=.004); hit(b, T + 'tenor_lower/tenor_mf_1.wav', t, g + 1, rng.uniform(-.3, .3), -.2)
    def dR(s, t, c, g): hit(s.b['rim'], f'VSCO 1 Percussion/drums/other/ethnic/giant/EthnicLargeStick_rimshot_{int(rng.integers(1, 4))}.wav', t, g + {'X': 0, 'x': -5, 'o': -10}[c], rng.uniform(-.4, .4), rng.uniform(-.5, .5))
    def dS(s, t, c, g):
        f = {'X': ('f_1', 'f_2', 0), 'x': ('mp_1', 'mp_1', 3), 'o': (f'p_{int(rng.integers(1, 5))}', 'pp_1', 3)}[c]; hit(s.b['snare'], f'VSCO 1 Percussion/drums/snare/drum3_marching/snare3_{f[int(rng.integers(2))]}.wav', t, g + f[2], 0, rng.uniform(-.1, .1))
    def timp(s, bar, x, note, g=0., v=4, roll=0., grow=True):
        P = ((41.45, 1), (46.84, 2), (49.50, 3), (52.43, 4), (54.56, 5)); m = midi(note); p, k = min(P, key=lambda q: abs(q[0] - m)); t = s.t(bar, x)
        if roll:
            R = {1: 42.04, 2: 47.53, 3: 49.43, 4: 52.18, 5: 54.88}; f = f'Percussion/Timpani/Rolls/Timpani{k}_Roll_{"v4" if k == 5 else "v5"}_rr1_Sum.wav'; z, on, _ = wav(f); y = soxr.resample(z[on + int(.4 * SR):on + int((roll + 1.2) * SR * 1.2)], SR * 2 ** ((m - R[k]) / 12), SR)[:int((roll + .5) * SR)]
            n = int(roll * SR); e = np.concatenate([np.linspace(.12, 1, n) ** 1.6 if grow else np.ones(n), np.linspace(1, 0, len(y) - n) ** 2]); s.b['timp'].put((y / np.abs(y).max() * e[:, None]).astype('float32'), t, db(g - 9)); return
        if k == 1: v = 3
        hit(s.b['timp'], f'Percussion/Timpani/Timpani{k}_Hit_v{v}_rr{int(rng.integers(1, 3))}_Sum.wav', t, g + (21 if k == 1 else 9 if v == 3 else 0), m - p)
    def crash(s, bar, x=0, g=0., soft=False): hit(s.b['cym'], 'VSCO 1 Percussion/varMetal/Cymbals/clash/crash_hit_' + ('mp_loose' if soft else ('fff_loose', 'fff_loose_2', 'ff_loose')[int(rng.integers(3))]) + '.wav', s.t(bar, x), g + (8 if soft else 0), rng.uniform(-1, 0), .15)
    def swell(s, bar, x=0, bars=2., g=0., f='susp_hit_softmall_roll4_fff_long'): swell(s.b['cym'], f'VSCO 1 Percussion/varMetal/Cymbals/susp/{f}.wav', s.t(bar, x), s.t(bar, x) - s.t(bar - bars, x), g - 3, tail=1.6)
    def gong(s, bar, x=0, g=0., f='fff'): hit(s.b['gong'], f'VSCO 1 Percussion/varMetal/Gong/gong_hit_{f}.wav', s.t(bar, x), g, -3, -.2)
    def boom(s, bar, x=0, g=0.): boom(s.b['sub'], s.t(bar, x), g)
    def harp(s, bar, pr, pat, lo, vel=.6, step=1.):
        for x, d, c in pr:
            r = at(root(c), lo); p = sorted((q - r) % 12 for q in pcs(c)); i = 0
            if '/' in c: p = [0] + [q for q in p if q][:2]
            while i * step < d - 1e-6:
                w = pat[int((x % 6) / step + i) % len(pat)]
                if w != '.': w = int(w, 16); s.b['harp'].note('harp', s.t(bar, x + i * step), r + p[w % 3] + 12 * (w // 3), 2.2, vel * (1 if i == 0 else rng.uniform(.72, .85)), rel=.6, short=True, jit=.006)
                i += 1

THEME = tune('G4 3 D5 3 | C5 1 D5 1 C5 1 Bb4 2 A4 1 | Bb4 3 G4 3 | A4 3 D5 3 | Bb4 3 F5 3 | Eb5 1 F5 1 Eb5 1 D5 2 C5 1 | D5 3 Bb4 3 | C5 3 A4 2 F4 1 | G4 3 D5 3 | G5 4 F5 1 Eb5 1 | D5 1 Eb5 1 D5 1 C5 2 Bb4 1 | C5 3 D5 3 | Eb5 3 D5 2 C5 1 | D5 3 C5 2 Bb4 1 | A4 3 F#4 2 A4 1 | G4 6')
CT = prog('Gm | Cm/Eb F5 | Gm | Dm | Bb | Cm F | Bb | F | Gm | Eb | Bb Gm | Cm Dm | Cm Bb/D | Gm Eb | D | Gm')
KD = {'Gm': 'G2', 'G': 'G2', 'Cm/Eb': 'Eb3', 'F': 'F3', 'F5': 'F3', 'Dm': 'D3', 'Bb': 'Bb2', 'Bb/D': 'D3', 'Cm': 'C3', 'C': 'C3', 'Eb': 'Eb3', 'D': 'D3'}
HYMN = tune('Bb4 3 Eb5 3 | D5 6 | C5 3 F5 3 | D5 6 | Eb5 3 G5 3 | F5 3 D5 3 | Eb5 3 C5 3 | D5 6 | Bb4 3 Eb5 3 | F5 6 | F5 3 A5 3 | Bb5 4 A5 1 G5 1 | G5 3 Eb5 3 | G5 3 F5 2 Eb5 1 | D5 3 G5 3 | F#5 6')
CB = prog('Eb | Bb | F | Gm | Eb | Bb | Cm | D | Eb | Bb | F | Gm | Cm | Eb | Dsus | D')
def cut(z, a, b): return [(x - a * 6, d, m) for x, d, m in z if a * 6 <= x < b * 6]
ARC = [(0, .92), (.3, 1), (.48, .88), (.6, 1.02), (.8, 1.02), (1, .88)]
def sub(pr, a, b=999): return [(x - a * 6, d, c) for x, d, c in pr if a * 6 <= x < b * 6]
def stage(P):
    """where everyone sits, how loud they play, how far away they are"""
    B = P.bus
    B('vn', pan=-.45, send=-7, level=-22, eq=[('hp', 170), ('hs', 7000, -2)]); B('va', pan=.1, send=-7, level=-25, eq=[('hp', 120)]); B('vc', pan=.4, send=-8, level=-23, eq=[('hp', 55)]); B('cb', pan=.55, send=-10, level=-25, eq=[('hp', 32)])
    B('lo_ost', pan=.3, send=-11, level=-21, eq=[('hp', 50), ('pk', 1800, 2.5, .8)], drive=8); B('hi_ost', pan=-.25, send=-9, level=-25, eq=[('hp', 170), ('pk', 2500, 2, .8)])
    B('hn', pan=-.3, send=-4, level=-19, eq=[('hp', 70)]); B('tb', pan=.35, send=-6, level=-20.5, eq=[('hp', 50), ('hs', 2500, 2)], drive=5); B('tu', pan=.45, send=-7, level=-25, eq=[('hp', 32)]); B('tp', pan=.2, send=-5.5, level=-21, eq=[('hp', 160)])
    B('choir', send=-3.5, level=-21.5, eq=[('hp', 110), ('pk', 2800, 2.5, .7)], width=1.3); B('men', send=-3.5, level=-23, eq=[('hp', 70)], width=1.3)
    B('low', send=-9, level=-17.5, eq=[('hp', 30), ('pk', 480, 3, .8), ('pk', 2400, 7, .7)], drive=12); B('mid', send=-8, level=-20, eq=[('hp', 60), ('pk', 520, 2, .8), ('pk', 2600, 5, .7)], drive=9); B('rim', send=-8, level=-31); B('snare', pan=-.1, send=-7, level=-27)
    B('timp', pan=-.15, send=-6, level=-22, eq=[('hp', 45), ('pk', 700, 3, .7)]); B('cym', send=-7, level=-27, eq=[('hp', 250)]); B('gong', pan=-.2, send=-7, level=-32); B('sub', send=-40, level=-24)
    B('Lhn', pan=-.25, send=-4.5, level=-17, eq=[('hp', 80), ('pk', 1600, 2, .8)]); B('Ltb', pan=.3, send=-6, level=-20.5, eq=[('hp', 60), ('hs', 2500, 2)], drive=5); B('Ltp', pan=.12, send=-5.5, level=-17.8, eq=[('hp', 160)]); B('Lvn', pan=-.35, send=-6, level=-20, eq=[('hp', 170), ('hs', 7000, -2)]); B('Lch', send=-3.5, level=-18.5, eq=[('hp', 130), ('pk', 2800, 2.5, .7)], width=1.2)
    B('harp', pan=-.5, send=-7, level=-24, width=.7); B('solo', pan=-.12, send=-6, level=-21, eq=[('hp', 180), ('hs', 6000, -2)]); B('wood', pan=.15, send=-6, level=-24, eq=[('hp', 200)])
SW = [(0, .55), (.5, 1), (1, .8)]; BRAAM = [(0, .35), (.12, 1), (.45, .7), (1, .5)]

def battle():
    P = Piece(85, lambda i: 132 if i < 486 else 128 if i < 492 else 120 if i < 498 else 108 if i < 504 else 92, 3.1); stage(P); q = [i for i in range(0)]
    o1, o2, o3 = ['003020', '003021'], ['023432', '023432'], ['003023', '013423']; H = '0.2.0.'
    # 0-7 the enemy on the horizon: low strings and drums
    g = prog('Gm | Gm | Gm | Gm | Gm | Gm | Eb | F'); P.ost('lo_ost', 'vc_spic', 0, g, o1, 43, .75, cresc=[(0, .7), (1, 1.1)], n=2); P.ost('lo_ost', 'cb_spic', 0, g, ['0..0..', '0..0.0'], 31, .8)
    P.ost('hi_ost', 'va_spic', 4, sub(g, 4), ['210210'], 55, .65, cresc=[(0, .6), (1, 1.1)], n=2); P.pad('vn', 'vn_trem', 2, sub(g, 2), 2, 67, 79, .5, att=.3, cresc=[(0, .35), (1, 1)])
    for b, c in ((4, 'Gm'), (6, 'Eb'), (7, 'F')):
        z = [(0, 12 if b == 4 else 6, c)]; P.bass('tu', 'tu_sus', b, z, 31, .85, shape=BRAAM); P.bass('tb', 'tb_sus', b, z, 36, .85, n=2, shape=BRAAM); P.pad('tb', 'tb_sus', b, z, 2, 46, 60, .75, shape=BRAAM, att=.06); P.pad('hn', 'hn_sus', b, z, 2, 50, 62, .75, shape=BRAAM, att=.06)
    P.drums(0, [dict(L='X.....'), dict(L='.....o'), dict(L='x....o', M='...o..'), dict(L='x..o.o', M='..o.oo'), dict(L='X..x.o', M='..o.oo'), dict(L='x..x.o', M='..oxoo'), dict(L='X..x.x', M='..oxox', R='..x..x'), dict(L='X.....X.....X.....'[::3], M='o.o.x.x.x.XX')])
    P.timp(6, 0, 'Eb3', -6, roll=P.t(8) - P.t(6)); P.swell(8, 0, 2.2); P.boom(0, 0, -5); P.boom(4); P.gong(0, 0, -9, 'mf')
    # 8-23 the theme: horns and trombones over the rowing drums
    P.crash(8); P.boom(8); d1 = [dict(L='X..x.o', M='..oxoo', R='....x.'), dict(L='X.ox.o', M='..oxox'), dict(L='X..x.o', M='..oxoo', R='....x.'), dict(L='X.x.x.', M='.o.oxx', R='x.x.x.')]
    d2 = [dict(L='X..x.x', M='..oxox', R='..x.x.', S='x.ooxo'), dict(L='X.ox.x', M='.ooxox', R='....x.', S='x.oxoo'), dict(L='X..x.x', M='..oxox', R='..x.x.', S='x.ooxo'), dict(L='X.X.X.', M='.x.x.X', R='x.x.x.', S='xoxoxo')]
    P.mel('Lhn', 'hn_sus', 8, THEME, -12, .86, n=3, cresc=ARC, stac='hn_stac'); P.mel('Ltb', 'tb_sus', 8, THEME, -12, .7, n=2, cresc=ARC, stac='tb_stac'); P.ost('lo_ost', 'vc_spic', 8, CT, o1, 41, .88, n=2); P.ost('lo_ost', 'cb_spic', 8, CT, ['0..0..', '0..0.0'], 29, .9)
    P.ost('hi_ost', 'va_spic', 8, CT, ['210210'], 53, .75, n=2); P.bass('tu', 'tu_sus', 8, CT, 29, .7, shape=[(0, 1), (.4, .7), (1, .6)]); P.drums(8, d1 * 2 + d2 * 2)
    hi = [z for z in CT if z[0] >= 48]; hi = [(x - 48, d, c) for x, d, c in hi]; P.ost('hi_ost', 'vn_spic', 16, hi, ['210210', '321321'], 67, .75, n=2); P.pad('men', 'aah', 16, hi, 3, 45, 62, .7, 2, att=.15, tops=None)
    st = tune('r 3 D5 1 r 2 | r 6 | r 3 Bb4 1 Bb4 1 r 1 | r 3 A4 1 r 1 A4 1 | r 6 | r 6 | r 3 D5 1 D5 1 r 1 | r 6'); P.mel('tp', 'tp_sus', 16, [n for n in st if n[0] < 48], 0, .7, n=2, stac='tp_stac'); P.crash(16, 0, -3); P.boom(16)
    # 24-27 broadside: everybody in twos against the drums
    br = prog('Eb | F | D | D'); hits = [(0, 1), (2, 1), (4, 1), (6, 1), (8, 1), (10, 1), (12, 1), (14, 1), (16, 1), (18, 5)]
    for x, d in hits:
        c = br[min(3, x // 6)][2]; up = 0 if x < 12 else 1; sh = BRAAM if d > 1 else None
        for k, i, st_, n, lo, h, v in (('hn', 'hn_sus', 'hn_stac', 2, 53, 67, .9), ('tb', 'tb_sus', 'tb_stac', 3, 43, 60, .9), ('tp', 'tp_sus', 'tp_stac', 2, 65, 75 + up * 3, .8)):
            for m in voices(c, n, lo, h, None): P.b[k].note(i, P.t(24, x), m, P.t(24, x + d) - P.t(24, x), v, n=2, att=.03, rel=.12, shape=sh); P.b[k].note(st_, P.t(24, x), m, .3, v, n=2, short=True)
        P.b['tu'].note('tu_stac', P.t(24, x), at(root(c), 29), .4, .9, n=2, short=True)
    P.ost('lo_ost', 'vc_spic', 24, br, ['001122'], 41, .95, acc=(1, .7, 1, .7, 1, .7), n=2); P.ost('lo_ost', 'cb_spic', 24, br, ['0.0.0.'], 29, .95, acc=(1,) * 6); P.ost('hi_ost', 'vn_spic', 24, br, ['001122', '223344'], 62, .85, acc=(1, .7, 1, .7, 1, .7), n=2); P.ost('hi_ost', 'va_spic', 24, br, ['001122'], 53, .85, n=2)
    P.drums(24, [dict(L='X.X.X.', M='.o.o.o', S='x.x.x.'), dict(L='X.X.X.', M='.o.oxx', S='x.x.x.'), dict(L='X.X.X.', M='.x.x.x', S='xoxoxo'), dict(L='X.....', M='..o.x.x.xxXX', S='..o.o.x.xxxx')]); P.timp(27, 0, 'D3', -3, roll=P.t(28) - P.t(27)); P.swell(28, 0, 2); P.crash(24, 0, -4); P.boom(27)
    # 28-43 the open sea: choir and strings
    P.crash(28); P.boom(28); P.gong(28, 0, -8, 'ff')
    P.mel('Lch', 'aah', 28, HYMN, 0, 1, n=4, att=.12, rel=.2, det=10); P.pad('choir', 'aah', 28, CB, 3, 53, 72, .6, 2, att=.15, tops=HYMN); P.mel('Lvn', 'vn_sus', 28, HYMN, 0, 1, n=3, att=.12, rel=.2); P.mel('Lvn', 'vn_sus', 36, cut(HYMN, 8, 16), 12, .8, n=2, att=.12, rel=.2)
    P.pad('hn', 'hn_sus', 28, CB, 3, 48, 65, .5, 1, att=.12, shape=[(0, .8), (.3, 1), (1, .8)]); P.bass('tb', 'tb_sus', 28, CB, 41, .6, n=2, shape=SW); P.bass('tu', 'tu_sus', 28, CB, 29, .75); P.bass('cb', 'cb_sus', 28, CB, 29, .8, n=2)
    P.ost('lo_ost', 'vc_spic', 28, CB, o2, 41, .72, n=2); P.ost('hi_ost', 'va_spic', 28, CB, ['234543'], 48, .7, n=2); P.ost('lo_ost', 'cb_spic', 28, CB, ['0....0'], 29, .8)
    call = tune('r 6 | r 3 F4 1 F4 1 F4 1 | r 6 | r 3 G4 1 G4 1 G4 1 | r 6 | r 3 D4 1 D4 1 F4 1 | r 6 | r 3 A4 1 A4 1 A4 1'); P.mel('hn', 'hn_sus', 28, call, 0, .95, n=3, att=.03, stac='hn_stac', sv=1.); P.mel('hn', 'hn_sus', 36, tune('r 6 | r 3 F4 1 F4 1 F4 1 | r 6 | r 3 G4 1 G4 1 G4 1 | r 6 | r 3 Eb4 1 Eb4 1 G4 1'), 0, .95, n=3, att=.03, stac='hn_stac', sv=1.)
    e1 = [dict(L='X....o', M='...o.o'), dict(L='x..X.x', M='..ox.o', R='...xxx'), dict(L='X....o', M='...o.o'), dict(L='x..X.x', M='.ooxox', R='...xxx')]; P.drums(28, e1 * 2 + [{**r, 'S': 'x.oxoo'} for r in e1 * 2]); P.drums(42, [dict(L='X.x.x.', M='.o.o.x'), dict(L='X.xXxX', M='x.x.x.x.XXXX')])
    for b, n in ((28, 'Eb3'), (29, 'Bb2'), (30, 'F3'), (31, 'G2'), (32, 'Eb3'), (33, 'Bb2'), (34, 'C3'), (35, 'D3'), (36, 'Eb3'), (37, 'Bb2'), (38, 'F3'), (39, 'G2'), (40, 'C3'), (41, 'Eb3'), (42, 'D3')): P.timp(b, 0, n, -2); P.timp(b, 5, n, -9, 3)
    P.timp(43, 0, 'D3', 0, roll=P.t(44) - P.t(43)); P.swell(36, 0, 1.5, -4); P.crash(36, 0, -2); P.swell(44, 0, 2.2, 1); th = cut(HYMN, 8, 16); P.mel('Ltp', 'tp_vib', 36, th, 0, .7, n=2, att=.05)
    # 44-59 the theme again with the whole fleet
    P.crash(44, 0, 1); P.boom(44, 0, 1); P.gong(44, 0, -4)
    P.mel('Ltp', 'tp_sus', 44, THEME, 0, .9, n=3, cresc=ARC, att=.04, stac='tp_stac'); P.mel('Lhn', 'hn_sus', 44, THEME, -12, .95, n=4, cresc=ARC, att=.05, stac='hn_stac'); P.mel('Lvn', 'vn_sus', 44, THEME, 12, .9, n=2, cresc=ARC, att=.07); P.mel('Lvn', 'vn_sus', 44, THEME, 0, .85, n=2, cresc=ARC, att=.07); P.pad('choir', 'aah', 44, CT, 4, 55, 77, .8, 2, att=.1)
    P.pad('tb', 'tb_sus', 44, CT, 3, 43, 62, .85, 1, att=.05, shape=[(0, 1), (.3, .8), (1, .7)]); P.bass('tu', 'tu_sus', 44, CT, 29, .9); P.bass('cb', 'cb_sus', 44, CT, 29, .85, n=2); P.ost('lo_ost', 'vc_spic', 44, CT, o3, 41, .95, n=2); P.ost('lo_ost', 'cb_spic', 44, CT, ['0..0.0'], 29, .95); P.ost('hi_ost', 'va_spic', 44, CT, ['210210', '321321'], 53, .9, n=2)
    P.drums(44, (d2[:3] + [dict(L='X.X.X.', M='x.x.x.x.XXXX', R='x.x.x.', S='xoxoxo')]) * 4, 1); P.crash(48, 0, -5); P.crash(52, 0, -1); P.crash(56, 0, -5); P.boom(52)
    for x, d, c in CT: P.timp(44, x, KD[c], -1)
    # 60-67 the drums alone, then the storm grows
    P.crash(60, 0, -1); P.boom(60, 0, 1); w = prog('Gm | Gm | Gm | Gm | Eb | Eb | F | D'); P.ost('lo_ost', 'vc_spic', 60, w, ['0.00.0', '0.0032'], 43, .8, cresc=[(0, .62), (1, 1.15)], n=2); P.ost('lo_ost', 'cb_spic', 60, w, ['0..0..'], 31, .85)
    k = [dict(L='X.xX.x', M='.oo.oo', R='..x..x'), dict(L='X.xXxx', M='.oo.ox', R='....x.'), dict(L='X.xX.x', M='.oo.oo', R='..x..x'), dict(L='X.X.X.', M='.x.x.xXXxxXX', R='x.x.x.')]; P.drums(60, k, -1); P.drums(64, [{**r, 'S': 'xooxoo'} for r in k[:3]] + [dict(L='X.X.XX', M='x.x.x.x.XXXX', S='xoxoxoxoxxxx')], 2)
    for b, c in ((60, 'Gm'), (62, 'Gm'), (64, 'Eb'), (66, 'F'), (67, 'D')):
        z = [(0, 12 if b < 66 else 6, c)]; v = {60: .62, 62: .7, 64: .85}.get(b, .98); P.bass('tu', 'tu_sus', b, z, 31, v, shape=BRAAM); P.bass('tb', 'tb_sus', b, z, 36, v, n=2, shape=BRAAM); P.pad('tb', 'tb_sus', b, z, 2, 46, 60, v * .9, shape=BRAAM, att=.05); P.pad('hn', 'hn_sus', b, z, 3, 50, 65, v * .95, shape=BRAAM, att=.05); P.pad('men', 'aah', b, z, 3, 43, 60, v * .85, 2, att=.06, shape=BRAAM)
    P.pad('choir', 'aah', 64, prog('Eb | Eb | F | D'), 3, 62, 78, .75, 2, att=.2, cresc=[(0, .5), (1, 1.15)]); P.pad('vn', 'vn_trem', 64, prog('Eb | Eb | F | D'), 3, 67, 86, .8, 1, att=.2, cresc=[(0, .5), (1, 1.2)]); P.ost('hi_ost', 'va_spic', 64, prog('Eb | Eb | F | D'), ['210210'], 55, .85, n=2, cresc=[(0, .7), (1, 1.1)]); P.timp(66, 0, 'D3', 1, roll=P.t(68) - P.t(66)); P.swell(68, 0, 3, 2)
    # 68-83 the hymn climbs, then the theme brings it home
    c3 = [(x - 48, d, c) for x, d, c in CB if x >= 48]; th = cut(HYMN, 8, 16); P.crash(68, 0, 2); P.boom(68, 0, 1); P.gong(68, 0, -3)
    P.mel('Lch', 'aah', 68, th, 0, .95, n=4, att=.1, rel=.2, det=10); P.pad('choir', 'aah', 68, c3, 3, 53, 74, .75, 2, att=.12, tops=th); P.mel('Lvn', 'vn_sus', 68, th, 12, .9, n=2, att=.1, rel=.15); P.mel('Lvn', 'vn_sus', 68, th, 0, .9, n=2, att=.1, rel=.15); P.mel('Ltp', 'tp_sus', 68, th, 0, .85, n=3, att=.05); P.mel('Lhn', 'hn_sus', 68, th, -12, .95, n=4, att=.06)
    P.pad('tb', 'tb_sus', 68, c3, 3, 43, 62, .85, 1, att=.06); P.bass('tu', 'tu_sus', 68, c3, 29, .9); P.bass('cb', 'cb_sus', 68, c3, 29, .9, n=2); P.ost('lo_ost', 'vc_spic', 68, c3, o2, 41, .95, n=2); P.ost('hi_ost', 'va_spic', 68, c3, ['234543'], 48, .9, n=2); P.drums(68, [{**r, 'S': 'xoxxoo'} for r in e1] * 2, 1); P.drums(75, [dict(M='....xxxxXXXX')])
    for b, n in ((68, 'Eb3'), (69, 'Bb2'), (70, 'F3'), (71, 'G2'), (72, 'C3'), (73, 'Eb3'), (74, 'D3')): P.timp(b, 0, n); P.timp(b, 5, n, -6, 3)
    P.timp(75, 0, 'D3', 1, roll=P.t(76) - P.t(75)); P.swell(76, 0, 1.6, 1); P.crash(72, 0, -2)
    f8 = cut(THEME, 8, 14); fc = [(x - 48, d, c) for x, d, c in CT if 48 <= x < 84]; P.crash(76, 0, 2); P.boom(76, 0, 1)
    P.mel('Ltp', 'tp_sus', 76, f8, 0, .98, n=3, att=.04, stac='tp_stac'); P.mel('Lhn', 'hn_sus', 76, f8, -12, 1, n=4, att=.05, stac='hn_stac'); P.mel('Lvn', 'vn_sus', 76, f8, 12, .95, n=2, att=.07); P.mel('Lvn', 'vn_sus', 76, f8, 0, .9, n=2, att=.07); P.pad('choir', 'aah', 76, fc, 4, 57, 79, .9, 2, att=.1); P.pad('tb', 'tb_sus', 76, fc, 3, 43, 62, .9, 1, att=.05)
    P.bass('tu', 'tu_sus', 76, fc, 29, .95); P.bass('cb', 'cb_sus', 76, fc, 29, .9, n=2); P.ost('lo_ost', 'vc_spic', 76, fc, o3, 41, 1, n=2); P.ost('hi_ost', 'va_spic', 76, fc, ['210210', '321321'], 53, .95, n=2); P.drums(76, d2[:3] + [dict(L='X.X.X.', M='x.x.x.x.XXXX', S='xoxoxo')] + d2[:2], 2)
    for x, d, c in fc: P.timp(76, x, KD[c])
    # 82-85 Eb, F, G minor: the last three blows
    for x, d, c, top in ((0, 6, 'Eb', 'G5'), (6, 6, 'F', 'A5'), (12, 10, 'Gm', 'Bb5')):
        z = [(x, d, c)]; sh = [(0, 1), (.25, .75), (.8, .95), (1, .9)] if x < 12 else [(0, 1), (.2, .8), (1, .35)]; dur = P.t(82, x + d) - P.t(82, x)
        for k_, i, st_, n, lo, h in (('hn', 'hn_sus', 'hn_stac', 3, 50, 67), ('tb', 'tb_sus', 'tb_stac', 3, 43, 62), ('tp', 'tp_sus', 'tp_stac', 3, 65, 82)):
            for m in voices(c, n, lo, h, None, midi(top)): P.b[k_].note(i, P.t(82, x), m, dur, 1, n=2, att=.03, rel=.35, shape=sh); P.b[k_].note(st_, P.t(82, x), m, .3, 1, n=2, short=True)
        P.b['vn'].note('vn_sus', P.t(82, x), midi(top), dur, .95, n=3, att=.06, rel=.4, shape=sh); P.b['vn'].note('vn_sus', P.t(82, x), midi(top) + 12, dur, .85, n=2, att=.06, rel=.4, shape=sh); P.pad('choir', 'aah', 82, z, 4, 57, 82, 1, 3, att=.07, rel=.5, shape=sh); P.pad('men', 'aah', 82, z, 3, 43, 60, .9, 2, att=.07, rel=.5, shape=sh)
        P.bass('tu', 'tu_sus', 82, z, 29, 1, att=.04, rel=.4, shape=sh); P.bass('cb', 'cb_sus', 82, z, 29, 1, n=2, att=.05, rel=.4, shape=sh); P.bass('vc', 'vc_sus', 82, z, 41, 1, n=2, att=.05, rel=.4, shape=sh); P.crash(82, x, 1); P.boom(82, x, 1); P.timp(82, x, {'Eb': 'Eb3', 'F': 'F3', 'Gm': 'G2'}[c], 3)
        if x < 12: P.ost('lo_ost', 'vc_spic', 82, z, ['000000'], 41, 1, n=2); P.ost('hi_ost', 'va_spic', 82, z, ['222222'], 53, 1, n=2)
    P.drums(82, [dict(L='X..X.X', M='..xxxx', S='xoxoxo'), dict(L='X..X.X', M='x.x.xxxxXXXX', S='xoxoxoxoxxxx'), dict(L='X.....')], 2); P.timp(83, 0, 'F3', 0, roll=P.t(84) - P.t(83)); P.gong(84, 0, 0); P.swell(84, 0, 1.6, 0)
    return P

def harbor():
    P = Piece(50, lambda i: 74 if i < 264 else 74 - (i - 264) * .45, 4.0, lead=.25); stage(P); B = P.b
    B['harp'].level = -23; B['solo'].level = -20; B['choir'].level = -22; B['low'].level = -22; B['vn'].level = -21; B['va'].level = -24; B['hn'].level = -20; B['cym'].level = -29; B['timp'].level = -25; B['tp'].level = -23; B['Lhn'].level = -18.5; B['Ltp'].level = -21; B['Lvn'].level = -20; B['Lch'].level = -20.5; B['gong'].level = -36; B['mid'].level = -24; B['snare'].level = -30
    leg = [(0, .8), (.35, 1), (1, .85)]; i4 = prog('Gm | Eb | Gm | F')
    # 0-3 dawn over the harbour
    P.harp(0, i4, '024643', 43, .55); P.pad('va', 'va_sus', 0, i4, 2, 53, 65, .35, 1, att=.3, rel=.5, shape=leg); P.bass('vc', 'vc_sus', 0, i4, 41, .4, att=.25, rel=.4, shape=leg); P.pad('men', 'ooh', 0, i4, 3, 48, 65, .4, 2, att=.2, rel=.6, shape=leg); P.dL(P.t(0), 'o', -4); P.dL(P.t(2), 'o', -4)
    # 4-19 the theme, alone: violin, then horn beneath it
    P.mel('solo', 'solo_vn', 4, THEME, 0, .8, n=1, cresc=[(0, .85), (.3, 1), (.48, .85), (.6, 1.1), (.8, 1.05), (1, .8)], att=.09, rel=.12); P.harp(4, CT, '024643', 41, .55); P.pad('va', 'va_sus', 4, CT, 2, 53, 67, .4, 1, att=.25, rel=.4, shape=leg); P.bass('vc', 'vc_sus', 4, CT, 41, .45, att=.2, rel=.35, n=2, shape=leg); P.bass('cb', 'cb_sus', 4, CT, 29, .4, att=.2, rel=.35, shape=leg)
    h2 = [(x - 48, d, c) for x, d, c in CT if x >= 48]; P.pad('hn', 'hn_sus', 12, h2, 2, 50, 65, .42, 1, att=.15, rel=.35, shape=leg); P.pad('men', 'ooh', 12, h2, 3, 50, 67, .5, 2, att=.2, rel=.5, shape=leg); P.pad('vn', 'vn_sus', 12, h2, 2, 62, 74, .4, 1, att=.25, rel=.4, shape=leg)
    ob = tune('D5 6 | Bb4 6 | Bb4 3 G4 3 | G4 3 A4 3 | G4 3 F4 3 | Bb4 3 G4 3 | F#4 6 | D4 6'); P.mel('wood', 'ob_sus', 12, ob, 0, .5, n=1, att=.05, rel=.15); P.mel('wood', 'fl_sus', 12, cut(THEME, 8, 16), 12, .45, n=1, att=.05, rel=.12)
    for b in range(12, 20, 2): P.dL(P.t(b), 'o', -3)
    P.timp(19, 0, 'G2', -12, roll=P.t(20) - P.t(19)); P.swell(20, 0, 1.4, -8, 'susp_hit_softmall_roll2_cresc')
    # 20-27 sails up: choir and strings
    hy, hc = cut(HYMN, 0, 8), [z for z in CB if z[0] < 48]; P.mel('Lch', 'aah', 20, hy, 0, .9, n=4, att=.15, rel=.25, det=10, cresc=[(0, .85), (1, 1.15)]); P.pad('choir', 'aah', 20, hc, 3, 53, 70, .5, 2, att=.18, rel=.35, tops=hy, cresc=[(0, .8), (1, 1.2)])
    P.mel('Lvn', 'vn_sus', 20, hy, 0, .88, n=2, att=.14, rel=.25, cresc=[(0, .8), (1, 1.2)]); P.pad('va', 'va_sus', 20, hc, 2, 55, 69, .6, 1, att=.2, rel=.3, shape=leg); P.bass('vc', 'vc_sus', 20, hc, 41, .65, att=.15, rel=.3, n=2, shape=leg); P.bass('cb', 'cb_sus', 20, hc, 29, .6, att=.15, rel=.3, shape=leg); P.pad('hn', 'hn_sus', 20, hc, 3, 48, 65, .45, 1, att=.12, rel=.3, shape=leg); P.harp(20, hc, '0246864202468642', 41, .55, .5)
    for b, n in enumerate(('Eb3', 'Bb2', 'F3', 'G2', 'Eb3', 'Bb2', 'C3')): P.timp(20 + b, 0, n, -8, 3); P.dL(P.t(20 + b), 'x' if b % 2 == 0 else 'o', -4)
    P.timp(27, 0, 'D3', -2, roll=P.t(28) - P.t(27)); P.swell(28, 0, 1.8, 0); P.bass('tb', 'tb_sus', 24, [(x - 24, d, c) for x, d, c in hc if x >= 24], 41, .55, n=2, att=.1, rel=.3, shape=leg); P.dM(P.t(27, 3), 'o', 0); P.dM(P.t(27, 4), 'x', -2); P.dM(P.t(27, 5), 'x', 0)
    # 28-43 the whole fleet at anchor: the theme in full
    P.crash(28, 0, 0); P.gong(28, 0, -10, 'mf'); P.boom(28, 0, -3)
    P.mel('Lhn', 'hn_sus', 28, THEME, -12, .85, n=4, cresc=ARC, att=.07, rel=.14, stac=None); P.mel('Lvn', 'vn_sus', 28, THEME, 0, .8, n=2, cresc=ARC, att=.1, rel=.15); P.mel('Lvn', 'vn_sus', 28, THEME, 12, .8, n=2, cresc=ARC, att=.1, rel=.15); P.pad('choir', 'aah', 28, CT, 4, 55, 77, .7, 2, att=.15, rel=.35, shape=leg); P.pad('va', 'va_sus', 28, CT, 2, 55, 70, .7, 1, att=.15, rel=.3)
    P.bass('vc', 'vc_sus', 28, CT, 41, .75, att=.12, rel=.25, n=2); P.bass('cb', 'cb_sus', 28, CT, 29, .7, att=.12, rel=.25); P.pad('tb', 'tb_sus', 28, CT, 3, 43, 60, .6, 1, att=.08, rel=.25, shape=leg); P.bass('tu', 'tu_sus', 28, CT, 29, .65, att=.08, rel=.25, shape=leg); P.harp(28, CT, '0246864202468642', 41, .6, .5)
    P.mel('Ltp', 'tp_vib', 36, cut(THEME, 8, 16), 0, .7, n=2, att=.05, rel=.12); m = [dict(L='X.....', M='....oo'), dict(L='x..o..'), dict(L='X.....', M='....oo'), dict(L='x..x.o', M='..o.oo')]; P.drums(28, m * 2, -3); P.drums(36, m + [dict(L='X..o.o', M='....oo'), dict(L='x..x..', M='..o..o'), dict(L='X..x.x', M='.oo.oo'), dict(L='X.....')], -1)
    for x, d, c in CT: P.timp(28, x, KD[c], -5 if x % 6 == 0 else -9, 3 if x < 48 else 4)
    P.swell(36, 0, 1.2, -3); P.crash(36, 0, -1); P.boom(36, 0, -3); P.timp(42, 0, 'D3', -3, roll=P.t(43) - P.t(42)); P.crash(43, 0, -4, True)
    # 44-49 the tide goes out
    o = prog('Eb | F5 | Gm | Eb | Gm | Gm'); P.mel('Lhn', 'hn_sus', 44, tune('G4 3 D5 3 | C5 1 D5 1 C5 1 Bb4 2 A4 1 | G4 6'), -12, .5, n=2, att=.1, rel=.3); P.harp(44, o[:4], '024643', 41, .5); P.harp(48, o[4:5], '012345', 43, .5); P.b['harp'].note('harp', P.t(49), 43, 3, .55, short=True, rel=1); P.b['harp'].note('harp', P.t(49, .3), 67, 3, .45, short=True, rel=1)
    P.pad('va', 'va_sus', 44, o, 2, 55, 67, .42, 1, att=.25, rel=.6, shape=leg, cresc=[(0, 1), (1, .5)]); P.bass('vc', 'vc_sus', 44, o, 41, .42, att=.2, rel=.6, shape=leg); P.pad('men', 'ooh', 44, o, 3, 50, 67, .5, 2, att=.2, rel=.8, shape=leg, cresc=[(0, 1), (1, .45)]); P.mel('solo', 'solo_vn', 46, tune('r 3 D5 3 | Eb5 3 D5 2 C5 1 | D5 6'), 0, .5, n=1, att=.12, rel=.6); P.dL(P.t(44), 'o', -3); P.dL(P.t(46), 'o', -5)
    return P

def victory():
    P = Piece(13, lambda i: 112 if i < 48 else 104 if i < 60 else 88, 4.0, lead=.1); stage(P); leg = [(0, 1), (.3, .85), (1, .9)]
    fan = tune('D5 1 D5 1 D5 1 G5 3 | r 3 D5 1 D5 1 D5 1 | A5 3 G5 1 F#5 1 A5 1 | G5 6'); fan = tune('G4 1 G4 1 G4 1 D5 3 | G4 1 G4 1 G4 1 D5 3'); c0 = prog('G | G')
    maj = tune('G4 3 D5 3 | C5 1 D5 1 C5 1 B4 2 A4 1 | B4 3 G4 3 | A4 3 D5 3 | G5 4 F#5 1 E5 1 | D5 1 E5 1 D5 1 C5 2 B4 1'); c1 = [(0, 6, 'G'), (6, 3, 'C'), (9, 3, 'D'), (12, 6, 'G'), (18, 6, 'D'), (24, 6, 'C'), (30, 3, 'G'), (33, 3, 'C')]
    P.crash(0); P.boom(0); P.drums(0, [dict(L='X..X..', M='.xx.oo', S='xoxxoo'), dict(L='X..X..', M='.xx.xxxxXXXX', S='xoxxxxxxxxxx')], 1)
    for k, i, st, tr, v, n in (('Ltp', 'tp_sus', 'tp_stac', 0, .9, 3), ('Lhn', 'hn_sus', 'hn_stac', -12, .95, 4)): P.mel(k, i, 0, fan, tr, v, n=n, att=.03, stac=st, sv=1.)
    P.mel('tp', 'tp_sus', 0, tune('r 3 B4 3 | r 3 B4 3'), 0, .8, n=2, att=.03); P.pad('tb', 'tb_sus', 0, [(3, 3, 'G'), (9, 3, 'G')], 3, 43, 60, .85, 1, att=.04, shape=leg); P.bass('tu', 'tu_sus', 0, [(0, 12, 'G')], 31, .85, att=.04); P.ost('lo_ost', 'vc_spic', 0, c0, ['003020'], 43, .9, n=2); P.ost('hi_ost', 'va_spic', 0, c0, ['210210'], 55, .85, n=2); P.ost('hi_ost', 'vn_spic', 0, c0, ['210210'], 67, .85, n=2)
    P.timp(0, 0, 'G2', 0); P.timp(0, 3, 'D3', -2); P.timp(1, 0, 'G2', 0); P.timp(1, 3, 'D3', -4, roll=P.t(2) - P.t(1, 3)); P.swell(2, 0, 1.5)
    # the theme, turned to major
    P.crash(2, 0, 1); P.boom(2); P.mel('Ltp', 'tp_sus', 2, maj, 0, .92, n=3, att=.04, stac='tp_stac'); P.mel('Lhn', 'hn_sus', 2, maj, -12, .97, n=4, att=.05, stac='hn_stac'); P.mel('Lvn', 'vn_sus', 2, maj, 12, .92, n=2, att=.08); P.mel('Lvn', 'vn_sus', 2, maj, 0, .9, n=2, att=.08); P.pad('choir', 'aah', 2, c1, 4, 55, 79, .85, 2, att=.1, rel=.25)
    P.pad('tb', 'tb_sus', 2, c1, 3, 43, 62, .85, 1, att=.05, shape=leg); P.bass('tu', 'tu_sus', 2, c1, 29, .9, att=.05); P.bass('cb', 'cb_sus', 2, c1, 29, .85, n=2, att=.06); P.ost('lo_ost', 'vc_spic', 2, c1, ['003023', '013423'], 41, .95, n=2); P.ost('hi_ost', 'va_spic', 2, c1, ['210210'], 53, .9, n=2)
    d = [dict(L='X..x.x', M='..oxox', R='..x.x.', S='x.ooxo'), dict(L='X.ox.x', M='.ooxox', S='x.oxoo')]; P.drums(2, d * 2 + [d[0], dict(L='X.X.X.', M='x.x.x.x.XXXX', S='xoxoxo')], 1)
    for x, _, c in c1: P.timp(2, x, {'G': 'G2', 'C': 'C3', 'D': 'D3'}[c], -1)
    # Eb, F, G major
    P.swell(8, 0, 1, -2); P.swell(10, 0, 1.6, 1)
    for x, d_, c, top in ((0, 6, 'Eb', 'G5'), (6, 6, 'F', 'A5'), (12, 14, 'G', 'B5')):
        z = [(x, d_, c)]; dur = P.t(8, x + d_) - P.t(8, x); sh = [(0, 1), (.25, .75), (.85, 1), (1, .9)] if x < 12 else [(0, 1), (.15, .75), (.55, 1), (1, .5)]
        for k, i, st, n, lo, h in (('hn', 'hn_sus', 'hn_stac', 3, 50, 67), ('tb', 'tb_sus', 'tb_stac', 3, 43, 62), ('tp', 'tp_sus', 'tp_stac', 3, 65, 83)):
            for m in voices(c, n, lo, h, None, midi(top)): P.b[k].note(i, P.t(8, x), m, dur, 1, n=2, att=.03, rel=.4, shape=sh); P.b[k].note(st, P.t(8, x), m, .3, 1, n=2, short=True)
        P.b['vn'].note('vn_sus', P.t(8, x), midi(top), dur, .95, n=3, att=.06, rel=.5, shape=sh); P.b['vn'].note('vn_sus', P.t(8, x), midi(top) + 12, dur, .85, n=2, att=.06, rel=.5, shape=sh); P.pad('choir', 'aah', 8, z, 4, 57, 83, 1, 3, att=.08, rel=.6, shape=sh); P.pad('men', 'aah', 8, z, 3, 43, 60, .9, 2, att=.08, rel=.6, shape=sh)
        P.bass('tu', 'tu_sus', 8, z, 29, 1, att=.04, rel=.4, shape=sh); P.bass('cb', 'cb_sus', 8, z, 29, 1, n=2, att=.05, rel=.4, shape=sh); P.bass('vc', 'vc_sus', 8, z, 41, 1, n=2, att=.05, rel=.4, shape=sh); P.crash(8, x, 1); P.boom(8, x); P.timp(8, x, {'Eb': 'Eb3', 'F': 'F3', 'G': 'G2'}[c], 3)
    P.drums(8, [dict(L='X..x.x', M='..oxox', S='xoxxoo'), dict(L='X..X.X', M='x.x.x.x.XXXX', S='xoxoxoxoxxxx'), dict(L='X.....'), dict(), dict(L='X.....')], 1); P.gong(10, 0, 0); P.timp(9, 0, 'F3', 0, roll=P.t(10) - P.t(9)); P.timp(10, 0, 'G2', -3, roll=P.t(12) - P.t(10)); P.crash(12, 0, 1); P.boom(12, 0, 1); P.timp(12, 0, 'G2', 4)
    P.b['tb'].note('tb_stac', P.t(12), 43, .4, 1, n=3, short=True); P.b['tu'].note('tu_stac', P.t(12), 31, .4, 1, n=3, short=True); P.swell(12, 0, 1.8, 1)
    return P

if __name__ == '__main__':
    OUT, SITE = W + 'out/', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'music', ''); os.makedirs(OUT, exist_ok=True)
    for name in sys.argv[1:] or ('battle', 'harbor', 'victory'):
        y, _ = mix(globals()[name]().b, {'battle': -14.5, 'harbor': -16.5, 'victory': -14}[name]); n = int(.8 * SR); y[-n:] *= np.linspace(1, 0, n)[:, None] ** 2
        sf.write(OUT + name + '.wav', y, SR, subtype='PCM_24'); print(name, round(len(y) / SR, 1), 's')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', OUT + name + '.wav', '-c:a', 'libmp3lame', '-b:a', '112k', '-map_metadata', '-1', SITE + name + '.mp3'], check=True)
