"""Index of the VSCO 2 CE samples used: true pitch, attack time and loudness of every recording."""
import os, re, json, sys
import numpy as np, soundfile as sf
W = os.path.join(os.environ.get('MUSIC_WORK', 'music-work'), '')     # holds vsco2/ and FluidR3_GM.sf2
R, IDX = W + 'vsco2/', W + 'index.json'
D = {
 'vc_spic': 'Strings/Cello Section/spic', 'vc_sus': 'Strings/Cello Section/susvib', 'vc_trem': 'Strings/Cello Section/trem',
 'va_spic': 'Strings/Viola Section/spic', 'va_sus': 'Strings/Viola Section/susvib', 'va_trem': 'Strings/Viola Section/trem',
 'vn_spic': 'Strings/Violin Section/Spic', 'vn_sus': 'Strings/Violin Section/susVib', 'vn_trem': 'Strings/Violin Section/Trem',
 'cb_spic': 'Strings/Solo Contrabass/Spic', 'cb_sus': 'Strings/Solo Contrabass/SusVib', 'solo_vn': 'Strings/Solo Violin/Arco Vib',
 'harp': 'Strings/Harp', 'hn_stac': 'Brass/F Horn/stac', 'hn_sus': 'Brass/F Horn/sus', 'tb_stac': 'Brass/Tenor Trombone/stac',
 'tb_sus': 'Brass/Tenor Trombone/sus', 'tp_stac': 'Brass/Trumpet/stac', 'tp_sus': 'Brass/Trumpet/sus', 'tp_vib': 'Brass/Trumpet/susvib',
 'tu_stac': 'Brass/Tuba/stac', 'tu_sus': 'Brass/Tuba/sus', 'fl_sus': 'Woodwinds/Flute/susvib', 'pic_sus': 'Woodwinds/Piccolo/Sus',
 'pic_stac': 'Woodwinds/Piccolo/Stac', 'ob_sus': 'Woodwinds/Oboe/Vib', 'glock': 'Percussion/Glock'}
NN = {n: i for i, n in enumerate(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])}
DYN = {'p': 1, 'mp': 1, 'mf': 2, 'f': 3}
def env(x, sr, ms=5):
    n = max(1, int(sr * ms / 1000)); m = len(x) // n
    return np.sqrt((x[:m * n].reshape(m, n) ** 2).mean(1) + 1e-14), n / sr
def f0fit(x, sr, midi):
    """harmonic sum around a guessed note: returns (score, cents)"""
    n = 1 << 17; w = np.hanning(len(x)); X = np.abs(np.fft.rfft(x * w, n)); f = sr / n
    X = np.sqrt(X); best = (-1, 0)
    for c in range(-90, 91, 3):
        f0 = 440 * 2 ** ((midi - 69 + c / 100) / 12); s = 0
        for h in range(1, 9):
            k = f0 * h / f
            if k + 1 >= len(X): break
            i = int(k); s += (X[i] + (X[i + 1] - X[i]) * (k - i)) / h ** .5
        if s > best[0]: best = (s, c)
    return best
def scan():
    out = {}
    for inst, d in D.items():
        fs = sorted(f for f in os.listdir(R + d) if f.lower().endswith('.wav')); rows = []
        for f in fs:
            m = re.search(r'_([A-G]#?)(-?\d)(?=[_.])', f)
            if not m: continue
            note = NN[m[1]] + 12 * (int(m[2]) + 1); v = re.search(r'_v(\d)', f); dy = re.search(r'_(p|mp|mf|f)\.wav', f)
            x, sr = sf.read(R + d + '/' + f, always_2d=True); y = x.mean(1); e, dt = env(y, sr); pk = e.max()
            on = int(np.argmax(e > pk * .06)); short = 'spic' in inst or 'stac' in inst or inst in ('harp', 'glock')
            first = e[on:on + int((.25 if short else .9) / dt)].max(); att = on + int(np.argmax(e[on:] > first * .6))
            a0 = int((att * dt + (.02 if short else .25)) * sr); seg = y[a0:a0 + int((.3 if short else 1.2) * sr)]
            if len(seg) < 2000: continue
            sc = {o: f0fit(seg, sr, note + o) for o in (0, 12)}
            end = len(e) - 1 - int(np.argmax(e[::-1] > pk * .05))
            body = y[int(att * dt * sr):int(att * dt * sr) + int((.18 if short else 1.5) * sr)]
            rows.append(dict(f=d + '/' + f, note=note, v=int(v[1]) if v else DYN[dy[1]] if dy else 1, sr=sr, on=on * dt, att=att * dt, end=end * dt,
                             rms=float(20 * np.log10(np.sqrt((body ** 2).mean()) + 1e-9)), pk=float(20 * np.log10(np.abs(x).max() + 1e-9)), sc={str(k): v2 for k, v2 in sc.items()}, ch=x.shape[1]))
        up = sum(r['sc']['12'][0] > r['sc']['0'][0] * .97 for r in rows); shift = 12 if up > len(rows) / 2 else 0
        for r in rows: r['midi'] = r['note'] + shift; r['cents'] = r['sc'][str(shift)][1]; del r['sc']
        out[inst] = rows
        c = [r['cents'] for r in rows]; lens = [r['end'] - r['on'] for r in rows]
        print(f"{inst:9s} {len(rows):3d} oct+{shift // 12} midi {min(r['midi'] for r in rows)}-{max(r['midi'] for r in rows)} cents med {np.median(c):.0f} worst {min(c)}..{max(c)} | v {sorted(set(r['v'] for r in rows))} | len {min(lens):.1f}-{max(lens):.1f}s | att {np.median([r['att'] - r['on'] for r in rows]) * 1000:.0f} ms on {np.median([r['on'] for r in rows]) * 1000:.0f} ms | rms {np.median([r['rms'] for r in rows]):.0f} sr {rows[0]['sr']} ch {rows[0]['ch']}", 'up', up)
    json.dump(out, open(IDX, 'w'))
if __name__ == '__main__': scan()
