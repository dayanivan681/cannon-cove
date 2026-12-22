"""One recording per note of the Fluid R3 choir (MIT), added to the sample index."""
import json, os, subprocess, sys
import numpy as np, soundfile as sf, mido
sys.path.insert(0, os.path.dirname(__file__))
from samples import env, IDX, W
OUT = os.path.abspath(W + 'choir') + '/'; os.makedirs(OUT, exist_ok=True)
ix = json.load(open(IDX))
for name, prog in (('aah', 52), ('ooh', 53)):
    mid = mido.MidiFile(ticks_per_beat=1000); tr = mido.MidiTrack(); mid.tracks.append(tr)
    tr.append(mido.MetaMessage('set_tempo', tempo=1000000)); tr.append(mido.Message('program_change', program=prog, time=0))
    notes = list(range(40, 85))
    for i, k in enumerate(notes):
        tr.append(mido.Message('note_on', note=k, velocity=105, time=500 if i == 0 else 2000)); tr.append(mido.Message('note_off', note=k, velocity=0, time=7000))
    mid.save(OUT + name + '.mid')
    subprocess.run(['fluidsynth', '-ni', '-q', '-R', '0', '-C', '0', '-g', '1.0', '-r', '44100', '-F', OUT + name + '.wav', W + 'FluidR3_GM.sf2', OUT + name + '.mid'], check=True, capture_output=True)
    x, sr = sf.read(OUT + name + '.wav', always_2d=True); rows = []
    for i, k in enumerate(notes):
        a = int((.5 + 9 * i) * sr); y = x[a:a + int(8.2 * sr)]; f = f'{OUT}{name}_{k}.wav'; sf.write(f, y.astype('float32'), sr, subtype='FLOAT')
        m = y.mean(1); e, dt = env(m, sr); pk = e.max(); on = int(np.argmax(e > pk * .06)); att = on + int(np.argmax(e[on:] > e[on:on + 180].max() * .6))
        rows.append(dict(f=f, note=k, midi=k, cents=0, v=1, sr=sr, on=on * dt, att=att * dt, end=7.3, rms=float(20 * np.log10(np.sqrt((m[int(att * dt * sr):int((att * dt + 1.5) * sr)] ** 2).mean()) + 1e-9)), pk=0, ch=2))
    ix[name] = rows
    print(name, len(rows), 'att ms', round(np.median([r['att'] - r['on'] for r in rows]) * 1000), 'rms', [round(r['rms']) for r in rows[::8]])
json.dump(ix, open(IDX, 'w'))
