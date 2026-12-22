"""A small sampler and mixer: places recorded notes on a stage, adds a concert hall, and masters the result."""
import json, os
import numpy as np, soundfile as sf, soxr
from scipy.signal import sosfilt, fftconvolve, butter
from scipy.ndimage import maximum_filter1d, uniform_filter1d
SR = 44100
W = os.path.join(os.environ.get('MUSIC_WORK', 'music-work'), '')     # holds vsco2/ and FluidR3_GM.sf2
SMP = W + 'vsco2/'
IX = json.load(open(W + 'index.json'))
for _k, _v in IX.items():
    for _r in _v:
        if abs(_r['cents']) > 28 and _r['midi'] < 54: _r['cents'] = 0     # too low and short to measure
rng = np.random.default_rng(11)
db = lambda d: 10 ** (d / 20)
NOTE = {n: i for i, n in enumerate(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])}
NOTE.update({'Db': 1, 'Eb': 3, 'Gb': 6, 'Ab': 8, 'Bb': 10})
def midi(s): return NOTE[s[:-1]] + 12 * (int(s[-1]) + 1)

# ---------------------------------------------------------------- samples
_raw, _sh, _rr = {}, {}, {}
def raw(r):
    f = r['f']
    if f not in _raw:
        x, sr = sf.read(f if f[0] == '/' else SMP + f, always_2d=True, dtype='float32')
        a = max(0, int((r['on'] - .004) * sr)); x = x[a:int((r['end'] + .2) * sr)].copy(); n = int(.003 * sr); x[:n] *= np.linspace(0, 1, n)[:, None]
        m = min(len(x), int(.12 * sr)); x[-m:] *= np.linspace(1, 0, m)[:, None]
        _raw[f] = x * db(-20 - r['rms'])
    return _raw[f]
def shifted(r, semis):
    k = (r['f'], round(semis * 50))
    if k not in _sh: _sh[k] = raw(r) if k[1] == 0 else soxr.resample(raw(r), SR * 2 ** (k[1] / 600), SR, quality='HQ')
    return _sh[k]
def choose(inst, m, vel, i):
    rows = IX[inst]; roots = sorted({r['midi'] for r in rows}, key=lambda q: abs(q - m)); near = [q for q in roots if abs(q - m) <= 5] or roots[:1]
    root = near[i % len(near)] if i else near[0]; same = [r for r in rows if r['midi'] == root]; vs = sorted({r['v'] for r in same})
    v = vs[min(len(vs) - 1, int(vel * len(vs)))]; same = [r for r in same if r['v'] == v]; k = (inst, root, v); _rr[k] = _rr.get(k, int(rng.integers(4))) + 1
    return same[_rr[k] % len(same)]

LOG = []
class Bus:
    name = ''
    def __init__(s, secs, pan=0., send=-9., level=-24., eq=(), drive=0., width=1.):
        s.x = np.zeros((int(secs * SR), 2), 'float32'); s.pan, s.send, s.level, s.eq, s.drive, s.width = pan, send, level, eq, drive, width
    def put(s, y, t, g=1., pan=0.):
        a = int(round(t * SR)); y = y[max(0, -a):]; a = max(a, 0); n = min(len(y), len(s.x) - a)
        if n <= 0: return
        th = (np.clip(s.pan + pan, -1, 1) + 1) * np.pi / 4; s.x[a:a + n, 0] += y[:n, 0] * g * 1.414 * np.cos(th); s.x[a:a + n, 1] += y[:n, 1] * g * 1.414 * np.sin(th)
    def note(s, inst, t, m, dur, vel=.8, n=1, spread=.2, rel=.14, att=None, shape=None, det=6, jit=.005, short=False):
        """n players; att = attack in seconds (skips slow bow starts); shape = [(0..1, gain)...] over the note"""
        LOG.append((s.name, inst, round(float(t), 4), int(m), round(float(dur), 4), round(float(vel), 3)))
        for i in range(n):
            r = choose(inst, m, vel, i); y = shifted(r, m - r['midi'] - r['cents'] / 100 + (0 if n == 1 else round(rng.uniform(-det, det) / 2) * 2 / 100))
            lead = (r['att'] - r['on'] + .004) * 2 ** ((r['midi'] - m) / 12); g = db(26 * np.log10(max(vel, .05))) / n ** .6; off = rng.normal(0, jit) + (i * .007 if n > 1 else 0)
            p = 0 if n == 1 else spread * (2 * i / (n - 1) - 1)
            if short:
                L = min(len(y), int((dur + rel) * SR)); z = y[:L].copy(); k = min(L, int(rel * SR)); z[-k:] *= np.linspace(1, 0, k)[:, None] ** 1.5; s.put(z, t - lead + off + (.02 if inst == 'cb_spic' else .004), g, p); continue
            want = min(lead, att) if att else lead; skip = int((lead - want) * SR); need = int((dur + rel + want) * SR); z = y[skip:]
            while len(z) < need and len(z) > SR:           # hold a long note by looping its middle
                k = int(.25 * SR); a = z[:-int(.3 * SR)]; b = z[int(.35 * len(z)):]; f = np.linspace(0, 1, k)[:, None] ** .5; mid = a[-k:] * f[::-1] + b[:k] * f; z = np.concatenate([a[:-k], mid, b[k:]])
            z = z[:need].copy(); L = len(z); e = np.ones(L, 'float32'); k = int(want * SR)
            if skip and k: e[:k] = np.sin(np.linspace(0, np.pi / 2, k)) ** 2
            if shape: e *= np.interp(np.linspace(0, 1, L), [q[0] for q in shape], [q[1] for q in shape]).astype('float32')
            k = min(L, int(rel * SR)); e[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2; s.put(z * e[:, None], t - want * (1.05 if inst in ('aah', 'ooh') else .7) + off, g, p)

_wav = {}
def wav(f):
    if f not in _wav:
        x, sr = sf.read(SMP + f, always_2d=True, dtype='float32'); e = np.abs(x).max(1); pk = e.max(); _wav[f] = (x, int(np.argmax(e > pk * .1)), int(np.argmax(uniform_filter1d(e, 2000))))
    return _wav[f]
def hit(bus, f, t, g=0., semis=0., pan=0., cut=None, jit=.0025):
    x, on, _ = wav(f); y = x[max(0, on - 60):]
    if semis: k = (f, round(semis, 2)); _sh.setdefault(k, soxr.resample(y, SR * 2 ** (semis / 12), SR, quality='HQ')) if k not in _sh else 0; y = _sh[k]
    if cut: y = y[:int(cut * SR)].copy(); k = int(cut * SR * .5); y[-k:] *= np.linspace(1, 0, k)[:, None] ** 2
    bus.put(y, t + rng.normal(0, jit), db(g + rng.uniform(-.7, .7)), pan)
def swell(bus, f, t, length, g=0., tail=1.2, peak=None, pan=0.):
    """a roll that grows for `length` seconds and peaks at t"""
    x, on, pk = wav(f); pk = int(peak * SR) if peak else pk; a = max(0, pk - int(length * SR)); y = x[a:pk + int(tail * SR)].copy(); n = pk - a; y[:n] *= (np.linspace(0, 1, n) ** 1.7)[:, None]; k = len(y) - n
    y[n:] *= (np.linspace(1, 0, k) ** 1.6)[:, None]; bus.put(y / (np.abs(x).max() + 1e-6), t - n / SR, db(g), pan)
def boom(bus, t, g=0., f0=105, f1=46, d=1.4):
    n = int(d * 2.2 * SR); q = np.arange(n) / SR; f = f1 + (f0 - f1) * np.exp(-q * 13); y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-q / d * 3.2) * np.minimum(1, q / .004); y = np.tanh(y * 1.6) / 1.3
    bus.put(np.stack([y, y], 1).astype('float32'), t, db(g))

# ---------------------------------------------------------------- mixing
def rbj(kind, f, g=0., q=.707):
    A = 10 ** (g / 40); w = 2 * np.pi * f / SR; c, a = np.cos(w), np.sin(w) / (2 * q)
    if kind == 'hp': b0, b1, b2, a0, a1, a2 = (1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a
    elif kind == 'lp': b0, b1, b2, a0, a1, a2 = (1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a
    elif kind == 'pk': b0, b1, b2, a0, a1, a2 = 1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A
    else:
        r = 2 * np.sqrt(A) * a; s = 1 if kind == 'hs' else -1
        b0, b1, b2 = A * ((A + 1) + s * (A - 1) * c + r), -2 * s * A * ((A - 1) + s * (A + 1) * c), A * ((A + 1) + s * (A - 1) * c - r)
        a0, a1, a2 = (A + 1) - s * (A - 1) * c + r, 2 * s * ((A - 1) - s * (A + 1) * c), (A + 1) - s * (A - 1) * c - r
    return np.array([[b0 / a0, b1 / a0, b2 / a0, 1, a1 / a0, a2 / a0]])
def eq(x, chain):
    for c in chain: x = sosfilt(rbj(*c), x, axis=0)
    return x
def loud(x, gate=-22):
    """gated loudness of the parts where it plays"""
    y = eq(x, [('hs', 1500, 4.0), ('hp', 38, 0, .5)]); n = int(.4 * SR); m = len(y) // n; p = (y[:m * n] ** 2).sum(1).reshape(m, n).mean(1) + 1e-12; l = -.691 + 10 * np.log10(p); return -.691 + 10 * np.log10(p[l > l.max() + gate].mean())
_ir = None
def hall(rt=2.3, pre=.022, secs=4.2):
    global _ir
    if _ir is not None: return _ir
    n = int(secs * SR); q = np.arange(n) / SR; g = np.random.default_rng(5); out = np.zeros((n, 2))
    for lo, hi, k in ((30, 160, 1.15), (160, 500, 1.08), (500, 1500, 1.), (1500, 4000, .72), (4000, 9000, .42), (9000, 16000, .22)):
        s = butter(2, [lo, hi], 'band', fs=SR, output='sos'); amp = 1. if lo < 4000 else .7
        for ch in (0, 1): out[:, ch] += sosfilt(s, g.standard_normal(n)) * np.exp(-6.9 * q / (rt * k)) * amp
    out *= (1 - np.exp(-q / .018))[:, None]
    for d, a in ((.011, .5), (.017, .42), (.023, .38), (.031, .33), (.041, .27), (.053, .22)):
        for ch in (0, 1): out[int((d + ch * .0023) * SR), ch] += a * 6 * (1 if ch else -1)
    out = np.concatenate([np.zeros((int(pre * SR), 2)), out]); out /= np.sqrt((out ** 2).sum(0)).mean(); _ir = out.astype('float32'); return _ir
def mix(buses, target=-15., report=True, tilt=()):
    dry = wet = 0; ir = hall(); rep = {}
    for k, b in buses.items():
        if not np.abs(b.x).max() > 0: continue
        x = eq(b.x.astype('float64'), b.eq)
        if b.drive: p = np.abs(x).max(); q = 10 ** (b.drive / 20) / p * .9; x = np.tanh(x * q) / q
        if b.width != 1: m = x.mean(1, keepdims=True); x = m + (x - m) * b.width
        g = db(b.level - loud(x)); x = x * g; dry = dry + x; wet = wet + x * db(b.send); rep[k] = x.astype('float32')
    w = np.stack([wet[:, 0] * .75 + wet[:, 1] * .25, wet[:, 1] * .75 + wet[:, 0] * .25], 1); w = eq(w, [('hp', 110, 0), ('hs', 6500, -3)])
    r = np.stack([fftconvolve(w[:, c], ir[:, c])[:len(w)] for c in (0, 1)], 1); y = eq(dry + r, [('hp', 34, 0), ('ls', 100, 3), ('hs', 5500, 1.5), *tilt])
    m, d = y.mean(1), (y[:, 0] - y[:, 1]) / 2; d = sosfilt(rbj('hp', 140), d) * .82; y = np.stack([m + d, m - d], 1)     # bass in the middle
    # glue: slow, gentle compression, then a lookahead limiter with a smooth release
    aim = target
    for _ in range(4):
        z = y * db(aim - loud(y, -10)); e = np.sqrt(uniform_filter1d((z ** 2).mean(1), int(.12 * SR)) + 1e-9); thr = db(-17); gr = np.where(e > thr, (thr / e) ** .4, 1.); z = z * uniform_filter1d(gr, int(.1 * SR))[:, None]
        z *= db(aim - loud(z, -10)); n = 44; m = len(z) // n + 1; q = np.zeros(m * n); q[:len(z)] = np.abs(z).max(1); bp = maximum_filter1d(q.reshape(m, n).max(1), 7); want = np.minimum(1, db(-1.4) / np.maximum(bp, 1e-9)); lg = np.empty(m); c = 1.
        for i, w1 in enumerate(want): c = w1 if w1 < c else c + (w1 - c) * .012; lg[i] = c
        lim = np.interp(np.arange(len(z)), (np.arange(m) + .5) * n, lg); out = z * lim[:, None]; miss = target - loud(out, -10)
        if abs(miss) < .25: break
        aim += miss
    out = np.clip(out, -db(-1), db(-1))
    if report: print('limiter works at most', round(20 * np.log10(lim.min()), 1), 'dB; on', round(float((lim < .84).mean() * 100), 1), '% of the time')
    return out.astype('float32'), rep
