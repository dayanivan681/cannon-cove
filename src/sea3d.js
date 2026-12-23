/* Cannon Cove 3D sea: three.js board views with water, ships, islands and battle effects.
   Built to hold 60 frames a second on a phone:
   - every model is one mesh, and one shader draws them all (see "solid things"), so there is little to order and nothing new to compile in battle;
   - sparks, smoke, sails, oars and marks move in the shaders: the script only starts them;
   - the placing and battle views share one renderer, and the costly pictures (mirror, shadows, small map) take turns;
   - everything is drawn once while the harbor is on screen, and the picture gets softer if the phone can't keep up (see "keeping time"). */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const KINDS = ['galleon', 'frigate', 'brig', 'schooner', 'sloop'];
const LEN = [5, 4, 3, 3, 2];
const COLS = 'ABCDEFGHIJ';
const CALM = matchMedia('(prefers-reduced-motion: reduce)'), reduced = () => CALM.matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const cellXZ = c => [(c % 10) - 4.5, ((c / 10) | 0) - 4.5];
const rest = () => new Promise(r => setTimeout(r));
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/* ---------------------------------------------------------------- shared assets */
let LIB = null, LITE = null, LOADING = null;
const unpack = (base, file, key) => new Promise((res, rej) => {
  // packs ship as base64 inside scripts: they load anywhere a script can, sandboxed hosts included
  const take = () => {
    const b64 = window[key]; if (!b64) return rej(new Error('empty ' + file));
    window[key] = null; const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); res(u.buffer);
  };
  if (window[key]) return take();
  const sc = document.createElement('script'); sc.src = base + file; sc.async = true; sc.onload = take; sc.onerror = () => rej(new Error(file + ' failed to load'));
  document.head.appendChild(sc);
});
function load(base) {
  if (LOADING) return LOADING;
  const gl = new GLTFLoader(), parse = b => new Promise((res, rej) => gl.parse(b, '', res, rej)), pack = (n, key) => unpack(base, 'models/' + n + '.js', key);
  return LOADING = (async () => {
    const [cove, row, extras, built] = await Promise.all([pack('cove', '__coveGLB').then(parse), pack('rowboat', '__rowGLB').then(parse), pack('extras', '__extrasGLB').then(parse), pack('builds', '__buildsBIN'), seaTile(base, 'relief'), seaTile(base, 'foam')]);
    const L = {};
    for (const n of ['tentacle', 'head', 'fort']) L[n] = join(pieces(extras.scene.getObjectByName(n), m => ({ ...look(m), move: n === 'tentacle' ? ARM : 0, both: n === 'tentacle' })));
    for (const n of ['isle0', 'isle1', 'isle2', 'isle3', 'barrel', 'crate']) {
      L[n] = join(pieces(cove.scene.getObjectByName(n), m => ({ ...look(m), rgb: [.66, .62, .56], both: n !== 'barrel' }), true));
    }
    await rest();
    L.rowboat = bakeRowboat(row);
    // the whole fleet was designed in 3D Builds: Cuervo Negro, Claude, Sirena, Gaviota and Colibri
    const B = readBuilds(built);
    for (const [i, n] of ['cuervo', 'claude', 'sirena', 'gaviota', 'colibri'].entries()) { await rest(); L[KINDS[i]] = buildBuilt(B, n, LEN[i]); }
    const small = {}; for (const k of [...KINDS, 'isle0', 'isle1', 'isle2', 'isle3']) { await rest(); small[k] = lite(L[k], .05); } small.rowboat = lite(L.rowboat, .1);   // for the small map
    await rest();
    const part = (g, y, rgb, o) => fromGeometry(g, { rgb: rgbOf(rgb), rough: .6, ...o }, new THREE.Matrix4().makeTranslation(0, y, 0));
    L.buoy = join([part(new THREE.CylinderGeometry(.19, .14, .16, 14), .06, '#c23520', { rough: .5 }), part(new THREE.CylinderGeometry(.195, .195, .05, 14), .11, '#f1e6cf'),
      part(new THREE.ConeGeometry(.13, .3, 14), .28, '#c23520', { rough: .5 }), part(new THREE.SphereGeometry(.07, 12, 8), .47, '#ff9a30', { glow: 2.6 })]);
    const wing = s => { const w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute([.07, 0, 0, -.07, 0, 0, -.05, 0, s * .34], 3)); w.computeVertexNormals(); return part(w, 0, '#f6f2ea', { rough: .8, move: WING, both: true }); };
    L.gull = join([part(new THREE.SphereGeometry(.055, 8, 6).scale(2, .8, .8), 0, '#f6f2ea', { rough: .8 }), wing(1), wing(-1)]);
    L.ball = join([part(new THREE.SphereGeometry(.11, 18, 12), 0, '#1d1d1f', { rough: .35, metal: .7 })]);
    L.chip = join([part(new THREE.BoxGeometry(.16, .035, .05), 0, '#6b4122', { rough: .8 })]);
    LITE = small; return LIB = L;
  })();
}

/* ---------------------------------------------------------------- solid things
   Each corner of a model carries what it is made of, so one material draws all of them and each model is one mesh:
   aPaint = colour and roughness; aKind = metal, glow, which picture it wears, how it moves; aUv = place on that picture. */
const PLAINLY = 0, PLANKS = 1, CANVAS = 2, PATCHED = 3, ROSE = 4, ROGER = 5, FLAGS = 6, WARM = 32;   // pictures; WARM: sun coming through the cloth
const SAIL = 1, FLAG = 3, ARM = 5, WING = 6, ROW = 16;                                               // movements; a sail or flag's back is one more
const rgbOf = c => new THREE.Color(c).toArray();
const look = m => { const e = m.emissive, k = m.emissiveIntensity, lit = Math.max(e.r, e.g, e.b) * k > 0; return { rgb: (lit ? e : m.color).toArray(), rough: m.roughness, metal: m.metalness, glow: lit ? k : 0 }; };
/* a mesh as plain numbers. `at` places it in its model */
function fromGeometry(g, look, at) {
  const { position: P, normal: N, color: C, uv: T } = g.attributes, n = P.count, read = (a, k) => { const o = new Float32Array(n * k); for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) o[i * k + c] = a.getComponent(i, c); return o; };
  return { pos: read(P, 3), nor: read(N, 3), rgb: C && read(C, 3), uv: T && look.skin ? read(T, 2) : null, idx: g.index ? g.index.array : Uint32Array.from({ length: n }, (_, i) => i), look, at };
}
function pieces(root, look, own) {
  root.updateMatrixWorld(true); const list = [], from = new THREE.Matrix4().copy(root.matrixWorld).invert(); if (own) from.premultiply(root.matrix);
  root.traverse(m => { if (m.isMesh) list.push(fromGeometry(m.geometry, look(m.material, m), from.clone().multiply(m.matrixWorld))); }); return list;
}
/* pieces → one geometry. Thin pieces (cloth, leaves) get a back of their own */
function join(list) {
  let nv = 0, ni = 0; for (const { pos, idx, look } of list) { const k = look.both ? 2 : 1; nv += pos.length / 3 * k; ni += idx.length * k; }
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), paint = new Uint8Array(nv * 4), kind = new Uint8Array(nv * 4), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const p = V3(), q = V3(), nm = new THREE.Matrix3(), byte = x => Math.round(clamp(x, 0, 1) * 255), srgb = x => byte(x <= .0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - .055);
  let v = 0, f = 0;
  for (const s of list) for (const side of s.look.both ? [1, -1] : [1]) {
    const { rgb, rough = .6, metal = 0, glow = 0, skin = 0, move = 0 } = s.look, n = s.pos.length / 3, base = rgb.map(srgb), what = [byte(metal), Math.round(glow * 50), skin, move + (side < 0 && move && move < ARM ? 1 : 0)];
    if (s.at) nm.getNormalMatrix(s.at);
    for (let i = 0; i < n; i++) {
      const o = v + i; p.fromArray(s.pos, i * 3); q.fromArray(s.nor, i * 3); if (s.at) { p.applyMatrix4(s.at); q.applyMatrix3(nm).normalize(); }
      p.toArray(pos, o * 3); nor[o * 4] = Math.round(q.x * 127 * side); nor[o * 4 + 1] = Math.round(q.y * 127 * side); nor[o * 4 + 2] = Math.round(q.z * 127 * side);
      for (let c = 0; c < 3; c++) paint[o * 4 + c] = s.rgb ? srgb(rgb[c] * s.rgb[i * 3 + c]) : base[c];
      paint[o * 4 + 3] = byte(rough); kind.set(what, o * 4); if (s.uv) { uv[o * 2] = s.uv[i * 2]; uv[o * 2 + 1] = s.uv[i * 2 + 1]; }
    }
    for (let i = 0; i < s.idx.length; i += 3) { idx[f++] = v + s.idx[i]; idx[f++] = v + s.idx[side > 0 ? i + 1 : i + 2]; idx[f++] = v + s.idx[side > 0 ? i + 2 : i + 1]; }
    v += n;
  }
  const g = new THREE.BufferGeometry(), set = (k, a, n, unit) => g.setAttribute(k, new THREE.BufferAttribute(a, n, unit));
  set('position', pos, 3); set('normal', nor, 4, true); set('aPaint', paint, 4, true); set('aKind', kind, 4); set('aUv', uv, 2); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); return g;
}
/* the same model with fewer corners: those of one colour that share a tiny box and face the same way become one */
function lite(g, size) {
  const A = g.attributes, n = A.position.count, P = A.position.array, N = A.normal.array, C = A.aPaint.array, K = A.aKind.array, I = g.index.array, boxes = new Map(), sum = [], box = new Uint32Array(n), ones = new Map(), from = [], to = new Uint32Array(n), idx = [];
  const at = x => Math.floor(x / size) + 512;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], a = Math.abs(N[i * 4]), b = Math.abs(N[i * 4 + 1]), c = Math.abs(N[i * 4 + 2]), k = ((K[i * 4 + 3] * 1024 + at(x)) * 1024 + at(y)) * 1024 + at(z); let q = boxes.get(k); if (q === undefined) { boxes.set(k, q = sum.length / 4); sum.push(0, 0, 0, 0); }
    box[i] = q; q *= 4; sum[q] += x; sum[q + 1] += y; sum[q + 2] += z; sum[q + 3]++;
    const faces = a > b && a > c ? (N[i * 4] > 0 ? 0 : 1) : b > c ? (N[i * 4 + 1] > 0 ? 2 : 3) : N[i * 4 + 2] > 0 ? 4 : 5, o = (((box[i] * 6 + faces) * 64 + K[i * 4 + 2]) * 32 + (C[i * 4] >> 3)) * 1024 + (C[i * 4 + 1] >> 3) * 32 + (C[i * 4 + 2] >> 3); let e = ones.get(o); if (e === undefined) { ones.set(o, e = from.length); from.push(i); } to[i] = e;
  }
  for (let f = 0; f < I.length; f += 3) { const [a, b, c] = [I[f], I[f + 1], I[f + 2]]; if (box[a] !== box[b] && box[b] !== box[c] && box[a] !== box[c]) idx.push(to[a], to[b], to[c]); }
  const out = new THREE.BufferGeometry(), m = from.length; for (const [k, a] of Object.entries(A)) { const w = a.itemSize, v = new a.array.constructor(m * w); from.forEach((i, j) => { for (let c = 0; c < w; c++) v[j * w + c] = a.array[i * w + c]; }); out.setAttribute(k, new THREE.BufferAttribute(v, w, a.normalized)); }
  const p = out.attributes.position.array; from.forEach((i, j) => { const q = box[i] * 4; for (let c = 0; c < 3; c++) p[j * 3 + c] = sum[q + c] / sum[q + 3]; });
  out.setIndex(new THREE.BufferAttribute(m > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1)); out.computeBoundingSphere(); return out;
}
/* smooth where a surface bends gently, sharp at its edges (radians), sharing every corner that can be shared. `v` holds whole numbers */
function crease(v, idx, angle) {
  const nc = idx.length, nf = nc / 3, cos = Math.cos(angle), place = new Uint32Array(v.length / 3), at = new Map(); let np = 0;
  for (let i = 0; i < place.length; i++) { const k = (v[i * 3] + 32768) * 4294967296 + (v[i * 3 + 1] + 32768) * 65536 + v[i * 3 + 2] + 32768; let q = at.get(k); if (q === undefined) at.set(k, q = np++); place[i] = q; }
  const N = new Float32Array(nf * 3), first = new Uint32Array(np + 1), round = new Uint32Array(nc);
  for (let f = 0; f < nf; f++) {
    const a = idx[f * 3] * 3, b = idx[f * 3 + 1] * 3, c = idx[f * 3 + 2] * 3, ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z) || 1; N[f * 3] = x / l; N[f * 3 + 1] = y / l; N[f * 3 + 2] = z / l;
    for (let k = 0; k < 3; k++) first[place[idx[f * 3 + k]] + 1]++;
  }
  for (let i = 0; i < np; i++) first[i + 1] += first[i];
  const fill = first.slice(); for (let i = 0; i < nc; i++) round[fill[place[idx[i]]]++] = (i / 3) | 0;
  const out = new Uint32Array(nc), src = [], nor = [], head = new Int32Array(np).fill(-1), next = [];
  for (let i = 0; i < nc; i++) {
    const q = place[idx[i]], f = ((i / 3) | 0) * 3, a = N[f], b = N[f + 1], c = N[f + 2]; let x = 0, y = 0, z = 0;
    for (let k = first[q]; k < first[q + 1]; k++) { const g = round[k] * 3; if (N[g] * a + N[g + 1] * b + N[g + 2] * c > cos) { x += N[g]; y += N[g + 1]; z += N[g + 2]; } }
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    let e = head[q]; while (e >= 0 && Math.abs(nor[e * 3] - x) + Math.abs(nor[e * 3 + 1] - y) + Math.abs(nor[e * 3 + 2] - z) > .004) e = next[e];
    if (e < 0) { e = src.length; src.push(idx[i]); nor.push(x, y, z); next.push(head[q]); head[q] = e; }
    out[i] = e;
  }
  const pos = new Float32Array(src.length * 3); src.forEach((s, i) => { pos[i * 3] = v[s * 3]; pos[i * 3 + 1] = v[s * 3 + 1]; pos[i * 3 + 2] = v[s * 3 + 2]; });
  return { pos, nor: Float32Array.from(nor), idx: out };
}

/* the 3D Builds ships (hundredths of a millimetre, bow +x, z up) */
function readBuilds(buf) {
  const n = new DataView(buf).getUint32(0, true), data = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  data.arr = (T, at, len) => new T(buf.slice(4 + n + at, 4 + n + at + len * T.BYTES_PER_ELEMENT));
  return data;
}
function paintLook(hex) {
  const gold = hex === '#e0a93a' || hex === '#f0bc48', glow = hex === '#ffd15e' || hex === '#ffd98a';
  return { rgb: rgbOf(hex), rough: gold ? .32 : .68, metal: gold ? .65 : 0, glow: glow ? 1.6 : 0 };
}
function clothLook(cloth, rose) {
  const cream = cloth === '#f0e3c0' || cloth === '#ece3c8', o = { rough: .86, move: SAIL, both: true };
  if (cloth === '#3b3d46') return { ...o, rgb: rgbOf('#42454f'), skin: PATCHED };
  return cream || rose ? { ...o, rgb: [1, 1, 1], skin: (rose ? ROSE : CANVAS) + WARM, glow: .13 } : { ...o, rgb: rgbOf(cloth), skin: CANVAS, glow: .1 };
}
function grid(nu, nv, at) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const [p, t] = at(i / nu, j / nv); pos.push(...p); uv.push(...t);
    if (i && j) { const a = j * (nu + 1) + i; idx.push(a - nu - 2, a - nu - 1, a, a - nu - 2, a, a - 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
/* a sail is the surface through three curves (foot, middle, head), the same ones the printed model uses */
function sailGeometry(curves) {
  const C = curves.map(c => new THREE.CatmullRomCurve3(c.map(p => V3(...p))));
  return grid(16, 8, (u, v) => {
    const q = C.map(c => c.getPoint(u)), w = [2 * (v - .5) * (v - 1), -4 * v * (v - 1), 2 * v * (v - .5)];
    return [[0, 1, 2].map(k => q.reduce((sum, p, i) => sum + p.getComponent(k) * w[i], 0)), [u, v]];
  });
}
const OWN_FLAGS = [];   // the ships that fly their own flag, in the order of their pictures
function buildBuilt(B, name, L) {
  const S = B[name], size = [0, 1, 2].map(i => S.hi[i] - S.lo[i]), mid = (S.lo[0] + S.hi[0]) / 2;
  const sx = (L - 0.06) / size[0], sz = Math.min(sx, 1.2 / size[1]), sy = sx * 0.82;
  const fit = new THREE.Matrix4().set(sx, 0, 0, -mid * sx, 0, 0, sy, -S.wl * sy, 0, -sz, 0, 0, 0, 0, 0, 1), small = fit.clone().scale(V3(.01, .01, .01)), list = [];
  for (const m of S.meshes) list.push({ ...crease(B.arr(Int16Array, m.v, m.nv * 3), B.arr(m.w ? Uint32Array : Uint16Array, m.i, m.ni), .6), look: paintLook(m.c), at: small });
  for (const s of S.sails) list.push(fromGeometry(sailGeometry(s.curves), clothLook(s.c || S.cloth, s.rose), fit));
  const { x, z, notch, point, color } = S.flag, cut = v => point ? Math.abs(2 * v - 1) * (x[1] - x[0]) : notch * (1 - Math.abs(2 * v - 1));
  list.push(fromGeometry(grid(14, 8, (u, v) => [[x[0] + u * (x[1] - x[0] - cut(v)), 0, z[0] + v * (z[1] - z[0])], [u, 1 - v]]), { rgb: [1, 1, 1], rough: color ? .8 : .86, skin: color ? FLAGS + OWN_FLAGS.push(S.flag) - 1 : ROGER, move: FLAG, both: true }, fit));
  const g = join(list); g.userData.muzzles = S.muzzles.map(p => V3(...p).applyMatrix4(fit)); return g;
}

/* the rowboat: its crew's stroke (two seconds, 48 pictures) is kept as a small table of places that the shader reads */
const WOODS = { oak: [.3, .15, .058], dark_oak: [.14, .065, .026], deck: [.62, .38, .18], mast: [.26, .12, .042], white_paint: [.85, .8, .66], blue_paint: [.022, .16, .38] };
const PLAIN = { black: [.014, .013, .012], rope: [.085, .055, .03], skin: [.55, .27, .16], skin2: [.25, .115, .055], beard: [.032, .015, .007], hat: [.018, .014, .012], cloth_red: [.55, .028, .018], cloth_navy: [.022, .05, .18], cloth_cream: [.78, .7, .52], cloth_brown: [.12, .06, .028] };
function rowLook(raw) {
  const n = raw.replace(/[._]\d+$/, '');
  return WOODS[n] ? { rgb: WOODS[n], rough: .55, skin: PLANKS } : PLAIN[n] ? { rgb: PLAIN[n], rough: .8 } : n === 'gold' ? { rgb: [.95, .66, .2], rough: .28, metal: 1 } : n === 'iron' ? { rgb: [.06, .06, .066], rough: .42, metal: .8 }
    : n === 'glass_glow' ? { rgb: [1, .5, .14], rough: .62, glow: 3.2 } : { rgb: [.4, .3, .2], rough: .62 };
}
let MOVES = null;
function bakeRowboat({ scene, animations }) {
  const mixer = new THREE.AnimationMixer(scene), moved = new Set(); for (const c of animations) { mixer.clipAction(c).play(); for (const t of c.tracks) moved.add(THREE.PropertyBinding.findNode(scene, THREE.PropertyBinding.parseTrackName(t.name).nodeName)); }
  const pose = k => { mixer.setTime(Math.min((k + 1) / 24, 1.9999)); scene.updateMatrixWorld(true); }, owner = m => { while (m && !moved.has(m)) m = m.parent; return m; };
  pose(0); const parts = [...moved], home = parts.map(p => p.matrixWorld.clone().invert()), W = parts.length * 3, table = new Float32Array(W * 48 * 4), M = new THREE.Matrix4();
  const g = join(pieces(scene, (mat, m) => ({ ...rowLook(mat.name), move: moved.size && owner(m) ? ROW + parts.indexOf(owner(m)) : 0 })));
  for (let k = 0; k < 48; k++) { pose(k); parts.forEach((p, i) => { const e = M.multiplyMatrices(p.matrixWorld, home[i]).elements; for (let r = 0; r < 3; r++) table.set([e[r], e[r + 4], e[r + 8], e[r + 12]], (k * W + i * 3 + r) * 4); }); }
  MOVES = new THREE.DataTexture(table, W, 48, THREE.RGBAFormat, THREE.FloatType); MOVES.needsUpdate = true; return g;
}

/* the pictures that things wear: planks, sailcloth and flags, stacked in one texture */
function drawTile(w, h, draw) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d', { willReadFrequently: true }), w, h); return cv; }
let SKINS = null;
function skinPictures() {
  if (SKINS) return SKINS;
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, tile = draw => drawTile(512, 512, draw);
  const planks = tile((g, W) => {
    for (let r = 0; r < 8; r++) {
      const y = r * 64, v = 190 + R() * 60; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, W, 64);
      for (let k = 0; k < 60; k++) { g.strokeStyle = `rgba(60,40,20,${.06 + R() * .16})`; g.lineWidth = .6 + R() * 1.8; const x = R() * W, yy = y + 4 + R() * 56; g.beginPath(); g.moveTo(x, yy); g.bezierCurveTo(x + 40, yy + R() * 6 - 3, x + 80, yy + R() * 6 - 3, x + 60 + R() * 120, yy); g.stroke(); }
      g.fillStyle = 'rgba(20,10,4,.72)'; g.fillRect(0, y, W, 4); const sx = R() * W; g.fillRect(sx, y, 4, 64);
      for (const dx of [-12, 14]) for (const dy of [16, 46]) { g.beginPath(); g.arc(sx + dx, y + dy, 3.2, 0, 6.3); g.fill(); }
    }
  });
  const cloth = patches => tile((g, W, H) => {
    g.fillStyle = '#efe3c6'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < .5 ? '255,250,230' : '150,120,80'},${.03 + R() * .05})`; const s = 4 + R() * 34; g.fillRect(R() * W, R() * H, s, s * .5); }
    g.strokeStyle = 'rgba(120,95,60,.42)'; g.lineWidth = 2.5;
    for (let x = 56; x < W; x += 80) { g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 7, H * .33, x - 7, H * .66, x, H); g.stroke(); }
    g.lineWidth = 3; g.beginPath(); g.moveTo(0, 150); g.quadraticCurveTo(W / 2, 172, W, 150); g.stroke();
    for (let x = 30; x < W; x += 44) { g.fillStyle = 'rgba(90,65,35,.75)'; g.fillRect(x, 156 + 10 * Math.sin(x / W * 3.14), 5, 20); }
    g.strokeStyle = 'rgba(130,100,60,.8)'; g.lineWidth = 12; g.strokeRect(6, 6, W - 12, H - 12);
    for (let i = 0; i < patches; i++) { const x = 40 + R() * 380, y = 60 + R() * 370, w = 40 + R() * 66, h = 36 + R() * 56; g.fillStyle = `rgba(150,112,70,${.28 + R() * .24})`; g.fillRect(x, y, w, h); g.setLineDash([7, 6]); g.lineWidth = 2; g.strokeStyle = 'rgba(70,45,25,.8)'; g.strokeRect(x + 4, y + 4, w - 8, h - 8); g.setLineDash([]); }
  });
  const canvas = cloth(0), patched = cloth(7);
  const rose = tile(g => {
    g.drawImage(canvas, 0, 0); g.translate(256, 246); g.scale(512 / 98, 512 / 54); g.fillStyle = '#b8271c'; g.beginPath();
    for (let i = 0; i < 16; i++) { const r = [15, 3.6, 9, 3.6][i % 4], a = Math.PI / 2 + i * Math.PI / 8; g.lineTo(r * Math.cos(a), -r * Math.sin(a)); }
    g.fill();
  });
  const roger = tile(g => {
    g.scale(4 / 3, 2); g.fillStyle = '#121114'; g.fillRect(0, 0, 384, 256); g.fillStyle = g.strokeStyle = '#f2ead8'; g.lineCap = 'round'; g.lineWidth = 20;
    for (const [a, b, c, d] of [[96, 120, 288, 220], [288, 120, 96, 220]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); for (const [x, y] of [[a, b], [c, d]]) { g.beginPath(); g.arc(x, y, 16, 0, 6.3); g.fill(); } }
    g.beginPath(); g.ellipse(192, 96, 66, 60, 0, 0, 6.3); g.fill(); g.fillRect(160, 130, 64, 42);
    g.fillStyle = '#121114'; for (const x of [166, 218]) { g.beginPath(); g.ellipse(x, 98, 17, 20, 0, 0, 6.3); g.fill(); } g.beginPath(); g.moveTo(192, 118); g.lineTo(182, 138); g.lineTo(202, 138); g.fill();
    for (let x = 172; x <= 212; x += 13) g.fillRect(x, 154, 3, 18);
  });
  // a ship's own flag: a color, maybe an emblem
  const flag = ({ color, emblem, ink }) => tile(g => {
    g.fillStyle = color; g.fillRect(0, 0, 512, 512); g.scale(2, 4); g.fillStyle = ink; g.translate(108, 64); g.beginPath();
    if (emblem === 'star') for (let i = 0; i < 10; i++) { const r = i % 2 ? 19 : 46, a = i * Math.PI / 5; g.lineTo(r * Math.sin(a), -r * Math.cos(a)); }
    if (emblem === 'gull') for (const [x, y] of [[-70, 4], [-34, -30], [0, -4], [34, -30], [70, 4], [34, -10], [0, 22], [-34, -10]]) g.lineTo(x, y);
    g.fill();
  });
  return SKINS = [tile(g => { g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 512); }), planks, canvas, patched, rose, roger, ...OWN_FLAGS.map(flag)];
}
function skins(size) {
  const all = skinPictures(), data = new Uint8Array(size * size * 4 * all.length);
  drawTile(size, size, g => all.forEach((cv, i) => { g.drawImage(cv, 0, 0, size, size); data.set(g.getImageData(0, 0, size, size).data, size * size * 4 * i); }));
  const t = new THREE.DataArrayTexture(data, size, size, all.length); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

/* Film curve and screen colours: the same sums three.js does, but switched by uShown, so that one program draws both the screen and the mirror */
const SHOW_GLSL = `
vec3 show(vec3 c){
  c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*(c/.6);
  c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.432951)+.238081);
  c=clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);
  return mix(pow(c,vec3(.41666))*1.055-.055, c*12.92, vec3(lessThanEqual(c,vec3(.0031308))));
}`;
function solid(U, { burnt = 0, alpha = 0, tint = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 }), own = { uBurnt: { value: burnt }, uTint: { value: tint } }; if (alpha) { m.transparent = true; m.opacity = alpha; }
  const swap = (s, o) => Object.entries(o).reduce((t, [k, v]) => t.replace(`#include <${k}>`, v), s);
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uBreeze: U.uBreeze, uMoves: U.uMoves, uSkins: U.uSkins, uShade: U.uShade, uShown: U.uShown }, own);
    s.vertexShader = swap(s.vertexShader, { common: `#include <common>
      attribute vec4 aPaint, aKind; attribute vec2 aUv; uniform float uBreeze; uniform sampler2D uMoves; varying vec4 vPaint, vGlow; varying vec3 vSkin;`,
    beginnormal_vertex: `vec3 objectNormal=normal; int way=int(aKind.w+.5); vec4 r0, r1, r2;
      if(way>=${ROW}){   // the rowboat and its crew
        float f=fract(uBreeze*.5)*48.; int a=int(f), b=(a+1)%48, c=(way-${ROW})*3; f-=float(a);
        r0=mix(texelFetch(uMoves,ivec2(c,a),0),texelFetch(uMoves,ivec2(c,b),0),f); r1=mix(texelFetch(uMoves,ivec2(c+1,a),0),texelFetch(uMoves,ivec2(c+1,b),0),f); r2=mix(texelFetch(uMoves,ivec2(c+2,a),0),texelFetch(uMoves,ivec2(c+2,b),0),f);
        objectNormal=vec3(dot(r0.xyz,normal),dot(r1.xyz,normal),dot(r2.xyz,normal));
      }`,
    begin_vertex: `vec3 transformed=position;
      if(way>=${ROW}) transformed=vec3(dot(r0,vec4(position,1.)),dot(r1,vec4(position,1.)),dot(r2,vec4(position,1.)));
      else if(way>0){
        vec3 wp=(modelMatrix*vec4(position,1.)).xyz; float t=uBreeze;
        if(way<${FLAG}){ float k=sin(3.14159*aUv.x)*sin(3.14159*clamp(aUv.y*.84+.02,0.,1.));
          transformed+=(way==${SAIL}?normal:-normal)*(sin(t*2.6+aUv.x*6.+aUv.y*4.+wp.x)*.016+sin(t*.9+wp.z*.7)*.028)*k; }
        else if(way<${ARM}){ float ph=t*7.-aUv.x*9.+wp.x+wp.z;
          transformed+=(way==${FLAG}?normal:-normal)*sin(ph)*.075*aUv.x; transformed.y+=cos(ph*.8)*.03*aUv.x; }
        else if(way==${ARM}){ float h=max(0.,position.y), ph=modelMatrix[3].x*2.1+modelMatrix[3].z*1.7;   // kraken arms sway and curl
          transformed.x+=sin(t*3.1+h*2.3+ph)*.11*h+h*h*(.04+.07*sin(t*1.4+ph)); transformed.z+=cos(t*2.5+h*1.8+ph)*.09*h; }
        else { float ph=float(gl_InstanceID)*1.26, flap=.55*sin(t*7.+ph)*(.5+.5*sin(t*.6+ph*3.)); transformed.y+=abs(position.z)*sin(flap); transformed.z=position.z*cos(flap); }
      }
      vPaint=vec4(mix(pow((aPaint.rgb+.055)/1.055,vec3(2.4)),aPaint.rgb/12.92,vec3(lessThanEqual(aPaint.rgb,vec3(.04045)))),aPaint.a);
      float sun=step(${WARM - .5},aKind.z); vSkin=vec3(aUv,aKind.z-${WARM}.*sun); vGlow=vec4(mix(vec3(1.),vec3(1.,.694,.434),sun)*aKind.y*.02,aKind.x/255.);` });
    s.fragmentShader = swap(s.fragmentShader, { common: `#include <common>
      uniform sampler2DArray uSkins; uniform float uBurnt, uTint, uShown; varying vec4 vPaint, vGlow; varying vec3 vSkin;${SHOW_GLSL}`,
    map_fragment: 'vec3 skin=texture(uSkins,vSkin).rgb; diffuseColor.rgb=mix(vPaint.rgb,vec3(1.,.0802,.0513),uTint)*skin*(1.-.78*uBurnt);',
    roughnessmap_fragment: 'float roughnessFactor=vPaint.a;', metalnessmap_fragment: 'float metalnessFactor=vGlow.a*(1.-.6*uBurnt);',
    emissivemap_fragment: 'totalEmissiveRadiance=mix(vPaint.rgb*skin*vGlow.rgb*(1.-uBurnt),vec3(.162,.007,.003),uTint);',
    // the graphics chip itself compares four neighbours of the shadow map at each look, so four looks give a soft edge
    shadowmap_pars_fragment: '#ifdef USE_SHADOWMAP\nuniform sampler2DShadow uShade;\n#endif\n' + THREE.ShaderChunk.shadowmap_pars_fragment.replace('shadow = texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );',
      'vec2 o=.75/shadowMapSize; shadow=.25*(texture(uShade,shadowCoord.xyz+vec3(o.x,o.y,0.))+texture(uShade,shadowCoord.xyz+vec3(-o.x,o.y,0.))+texture(uShade,shadowCoord.xyz+vec3(o.x,-o.y,0.))+texture(uShade,shadowCoord.xyz-vec3(o.x,o.y,0.)));'),
    tonemapping_fragment: 'if(uShown>.5) gl_FragColor.rgb=show(gl_FragColor.rgb);', colorspace_fragment: '' });
  };
  m.customProgramCacheKey = () => 'solid'; return m;
}

/* ---------------------------------------------------------------- sky and water */
/* the sea tile, sculpted in 3D Builds and baked to pictures: slopes and height of the waves, and the curls of foam */
const TILE = {};
const seaTile = (base, name) => new Promise(ok => new THREE.TextureLoader().load(base + 'art/sea-' + name + '.webp', t => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; TILE[name] = t; ok();
}, undefined, () => { TILE[name] = new THREE.DataTexture(new Uint8Array(name === 'foam' ? [0, 0, 0, 255] : [128, 128, 128, 255]), 1, 1); TILE[name].needsUpdate = true; ok(); }));
/* soft noise that repeats every 16 units: clouds in red, a single octave in green */
let NOISE = null;
function noiseTile() {
  if (NOISE) return NOISE;
  let seed = 41; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 256, data = new Uint8Array(N * N * 2);
  const field = k => { const a = Float32Array.from({ length: k * k }, R); return (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), at = (p, q) => a[(q % k) * k + p % k], l = (p, q, t) => p + (q - p) * t; return l(l(at(i, j), at(i + 1, j), u), l(at(i, j + 1), at(i + 1, j + 1), u), v); }; };
  const one = field(16), two = field(34);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + .5) / 16, y = (j + .5) / 16, a = one(x, y), o = (j * N + i) * 2; data[o] = (a * .64 + two(x * 2.125, y * 2.125) * .36) * 255; data[o + 1] = a * 255; }
  const t = NOISE = new THREE.DataTexture(data, N, N, THREE.RGFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const SKY_GLSL = `
uniform vec3 uSunDir;
vec3 skyBase(float y){ return mix(mix(vec3(.70,.80,.86),vec3(.38,.60,.84),smoothstep(0.,.14,y)),vec3(.12,.32,.68),smoothstep(.1,.6,y)); }`;
const SKY_VS = `varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }`;
const SKY_FS = SKY_GLSL + SHOW_GLSL + `
uniform float uTime, uShown; varying vec3 vDir;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.13+vec2(7.1,3.7); a*=.5; } return s; }
void main(){
  vec3 d=normalize(vDir); float y=max(d.y,0.), s=max(dot(d,uSunDir),0.); vec3 c=skyBase(y);
  c+=vec3(1.,.92,.74)*(pow(s,900.)*7.+pow(s,40.)*.3+pow(s,5.)*.08);
  c=mix(c,vec3(1.05,1.06,1.08),smoothstep(.5,.86,fbm(d.xz/(y+.14)*1.5+vec2(uTime*.006,0.)))*smoothstep(.015,.14,y)*.8);
  if(d.y<.08){   // hills on the horizon
    float az=atan(d.x,d.z), ridge=(.012+.040*fbm(vec2(az*7.,3.))+.010*fbm(vec2(az*31.,9.)))*smoothstep(.34,.58,vn(vec2(az*3.1,.5)));
    c=mix(c,mix(vec3(.10,.17,.07),vec3(.30,.42,.46),.28+.25*vn(vec2(az*19.,d.y*90.))),(1.-smoothstep(ridge-.0015,ridge+.0015,d.y))*step(.004,ridge));
  }
  gl_FragColor=vec4(uShown>.5?show(c):c,1.);
}`;
const WATER_VS = `
uniform float uTime; uniform sampler2D uWaves; uniform mat4 uMirror, uShadeAt; varying vec3 vPos, vShade; varying vec4 vMirror;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vec2 p=w.xz; float far=smoothstep(6.,16.,length(p));
  w.y+=(texture2D(uWaves,p*.085+vec2(uTime*.012,uTime*.007)).z-.5)*mix(.05,.2,far)+sin(p.x*.4+uTime*.9+p.y*.2)*mix(.012,.12,far);
  vPos=w.xyz; vMirror=uMirror*w; vShade=(uShadeAt*vec4(p.x,.055,p.y,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const WATER_FS = SKY_GLSL + SHOW_GLSL + `
uniform float uTime, uRefOn; uniform sampler2D uDist, uMask, uWaves, uFoam, uRefl, uNoise; varying vec3 vPos, vShade; varying vec4 vMirror;
#ifndef MAP
uniform sampler2DShadow uShade;
#endif
void main(){
  vec2 p=vPos.xz; float t=uTime;
  vec3 eye=cameraPosition-vPos; float range=length(eye); vec3 V=eye/range;
  // the sculpted waves laid down three times: each at its own size and heading, each drifting its own way
  vec3 a=texture2D(uWaves, p*.085+vec2(t*.012,t*.007)).xyz*2.-1.;
  vec3 b=texture2D(uWaves, vec2(p.y*.42,-p.x*.2)+vec2(-t*.03,t*.014)).xyz*2.-1.;
  vec3 c=texture2D(uWaves, vec2(p.x*.8-p.y*.6,p.x*.6+p.y*.8)*.034+vec2(-t*.004,t*.006)).xyz*2.-1.;
  vec2 broad=a.xy*.6+vec2(c.x*.8+c.y*.6,c.y*.8-c.x*.6)*.5, fine=vec2(-b.y*.5,b.x), slope=broad*.75+fine*.6;
  float h=(a.z+b.z*.5+c.z)/2.5, rough=mix(.17,.06,smoothstep(18.,80.,range));
  vec3 N=normalize(vec3(-slope.x*rough,1.,-slope.y*rough)), R=reflect(-V,N); R.y=abs(R.y);
  float fr=1.-max(dot(N,V),0.); fr*=fr; fr=.03+.97*fr*fr;
  vec2 cell=p+5.; float inb=step(0.,cell.x)*step(cell.x,10.)*step(0.,cell.y)*step(cell.y,10.);
  float d=mix(3.,texture2D(uDist,cell*.1).r*3.,inb);
  vec3 col=mix(vec3(.033,.088,.153),vec3(.060,.138,.215),smoothstep(-.6,.6,h));
  col*=1.+clamp(dot(slope,-uSunDir.xz),-1.,1.)*.3;   // the side of each wave that faces the sun is lighter
  col=mix(col,vec3(.03,.36,.38),(1.-smoothstep(.25,.95,d))*.8);
  // the sky lies on the water, with big soft clouds sliding through the ripples
  float cloud=smoothstep(.48,.84,texture2D(uNoise,((p+N.xz*11.)*vec2(.085,.15)+vec2(t*.014,0.))*.0625).r);
  col=mix(col,mix(skyBase(R.y)*vec3(.74,.80,.88),vec3(.44,.55,.69),cloud*.6),clamp(fr*.8+.07+cloud*.26,0.,.8));
#ifndef MAP
  // ships, islands and the fort, mirrored: the broad waves bend the picture, as glass would
  vec4 ref=texture2D(uRefl,vMirror.xy/vMirror.w+(broad+fine*.45)*vec2(.5,.62)/range);
  float kr=clamp(fr+mix(.62,.3,smoothstep(.55,.9,V.y)),0.,.84)*uRefOn;
  col=col*(1.-ref.a*kr)+ref.rgb*vec3(.64,.72,.76)*kr;
#endif
  float s=max(dot(R,uSunDir),0.);
  col+=vec3(1.,.96,.9)*(pow(s,900.)*.35+pow(s,60.)*.006);
  float foam=0.;
  if(d<.42) foam=(1.-smoothstep(.3,.42,d))*smoothstep(.1,.2,d)*smoothstep(.35,.65,textureLod(uNoise,(p*7.+vec2(t*.6,-t*.4))*.0625,1.).g*.6+textureLod(uNoise,(p*15.-t*.5)*.0625,1.5).g*.4);   // surf round the islands
  // sculpted curls of foam, which come and go as the swell passes under them
  vec2 ride=slope*.012;
  float curls=texture2D(uFoam,p*.25+vec2(t*.009,-t*.005)+ride).r*smoothstep(.05,.6,c.z+a.z*.3)
    +texture2D(uFoam,vec2(-p.y,p.x)*.4+vec2(-t*.013,t*.008)+ride).r*smoothstep(.1,.65,a.z*.3-c.z)*.7;
  foam+=curls*sqrt(curls)*smoothstep(-.6,.5,b.z)*mix(.8,.35,smoothstep(13.,30.,range))*(1.-inb*.35);
  col=mix(col,vec3(.9,.93,.95),clamp(foam,0.,.85));
  vec2 g=abs(fract(cell)-.5); float m=max(g.x,g.y), lw=fwidth(cell.x)*1.3;
  col=mix(col,vec3(.55,.9,.95),(1.-smoothstep(0.,lw,.5-m))*inb*.22);
  col=mix(col,vec3(1.,.72,.3),(1.-smoothstep(.02,.02+lw,abs(max(abs(p.x),abs(p.y))-5.02)))*.75);
  vec4 k=texture2D(uMask,(floor(cell)+.5)*.1)*inb;
  float inner=1.-smoothstep(.4,.5,m), edge=smoothstep(.37,.45,m)*(1.-smoothstep(.47,.5,m)), pulse=.75+.25*sin(t*5.);
  col=mix(col,vec3(1.),k.g*(.2*inner+.7*edge)*pulse);
  col=mix(col,vec3(1.,.22,.14),k.r*(.1*inner+.5*edge));
  col=mix(col,vec3(1.,.66,.14),k.b*(.34*inner+.75*edge)*(.8+.2*sin(t*3.)));
  col=mix(col,vec3(.30,.52,.76),smoothstep(30.,90.,range));
  col=show(col);
#ifndef MAP
  col*=.86+.14*texture(uShade,vec3(vShade.xy,vShade.z-.0006));   // the shadows of ships and islands
#endif
  gl_FragColor=vec4(col,1.);
}`;

/* ---------------------------------------------------------------- sparks, smoke and spray
   Each one flies by itself in the shader. The script only writes how it starts, so a calm sea costs nothing. */
const SPARK_VS = SHOW_GLSL + `
attribute vec2 aTime; attribute vec3 aVel; attribute vec4 aFrom, aTo, aHow; uniform float uNow, uScale, uShown; varying vec4 vInk;
void main(){
  float s=uNow-aTime.x, k=s/max(aTime.y,.001); if(k<0.||k>=1.){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vInk=vec4(0.); return; }
  float d=aHow.w, e=d>.001?(1.-exp(-d*s))/d:s; vec3 p=position+aVel*e; p.y-=d>.001?aHow.z*(s-e)/d:.5*aHow.z*s*s;   // slowed by the air, pulled by its weight
  vInk=mix(aFrom,aTo,k); vInk.a*=min(1.,s*12.); if(uShown>.5) vInk.rgb=show(vInk.rgb);
  vec4 mv=modelViewMatrix*vec4(p,1.); gl_PointSize=mix(aHow.x,aHow.y,k)*uScale/max(.001,-mv.z); gl_Position=projectionMatrix*mv; }`;
const SPARK_FS = `uniform sampler2D uTex; varying vec4 vInk; void main(){ gl_FragColor=vec4(vInk.rgb,vInk.a*texture2D(uTex,gl_PointCoord).a); }`;
class Sparks {
  constructor(U, n, tex, additive) {
    this.n = n; this.i = 0; this.from = -1; this.end = -1; this.now = { value: 0 };
    const buf = this.buf = new THREE.InterleavedBuffer(new Float32Array(n * 20), 20).setUsage(THREE.DynamicDrawUsage), g = new THREE.BufferGeometry();
    for (const [k, size, at] of [['position', 3, 0], ['aTime', 2, 3], ['aVel', 3, 5], ['aFrom', 4, 8], ['aTo', 4, 12], ['aHow', 4, 16]]) g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, size, at));
    this.obj = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uTex: { value: tex }, uNow: this.now, uScale: U.uScale, uShown: U.uShown }, vertexShader: SPARK_VS, fragmentShader: SPARK_FS, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    this.obj.frustumCulled = false; this.obj.visible = false; this.obj.renderOrder = additive ? 6 : 5; this.obj.layers.enable(1);
  }
  emit({ p, v = [0, 0, 0], life = 1, c0 = [1, 1, 1], c1 = c0, a0 = 1, a1 = 0, s0 = .2, s1 = s0, g = 0, drag = 0 }) {
    const o = this.i * 20, a = this.buf.array; a.set(p, o); a[o + 3] = this.now.value; a[o + 4] = life; a.set(v, o + 5); a.set(c0, o + 8); a[o + 11] = a0; a.set(c1, o + 12); a[o + 15] = a1; a[o + 16] = s0; a[o + 17] = s1; a[o + 18] = g; a[o + 19] = drag;
    if (this.from < 0) this.from = this.i; this.i = (this.i + 1) % this.n; this.end = Math.max(this.end, this.now.value + life);
  }
  /* sends the new ones, and rests when the last one has faded */
  update(t) {
    this.now.value = t; this.obj.visible = t < this.end; if (this.from < 0) return;
    const b = this.buf; if (this.i > this.from) b.addUpdateRange(this.from * 20, (this.i - this.from) * 20); else { b.addUpdateRange(this.from * 20, (this.n - this.from) * 20); if (this.i) b.addUpdateRange(0, this.i * 20); }
    b.needsUpdate = true; this.from = -1;
  }
}

/* ---------------------------------------------------------------- flat things on the water, all in one go:
   letters and numbers, foam where a shot missed, scorch marks, ripples, shadows of cannonballs, the aiming ring */
let FLAT = null;
function flatPictures() {
  if (FLAT) return FLAT;
  const W = 1024, H = 512, tiles = [], cv = drawTile(W, H, g => {
    const tile = (x, y, s, draw) => { tiles.push(new THREE.Vector4(x / W, y / H, s / W, s / H)); g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip(); g.translate(x + s / 2, y + s / 2); draw(); g.restore(); };
    const dot = (x, y, r, a) => { g.fillStyle = `rgba(255,255,255,${a})`; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); };
    tile(4, 4, 256, () => {   // foam
      for (let i = 0; i < 260; i++) { const a = rnd(0, 6.283), r = rnd(70, 114) + Math.sin(a * 5) * 6; dot(Math.cos(a) * r, Math.sin(a) * r, rnd(3, 8), rnd(.25, .8)); }
      for (let i = 0; i < 60; i++) { const a = rnd(0, 6.283), r = rnd(10, 60); dot(Math.cos(a) * r, Math.sin(a) * r, rnd(2, 6), rnd(.1, .35)); }
    });
    tile(268, 4, 256, () => {   // aiming ring
      g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = 12; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(0, 0, 96, k * Math.PI / 2 + .25, k * Math.PI / 2 + 1.3); g.stroke(); }
      g.lineWidth = 8; for (let k = 0; k < 4; k++) { g.save(); g.rotate(k * Math.PI / 2); g.beginPath(); g.moveTo(0, -120); g.lineTo(0, -70); g.stroke(); g.restore(); } dot(0, 0, 9, 1);
    });
    tile(532, 4, 128, () => { g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 7; g.beginPath(); g.arc(0, 0, 52, 0, 6.283); g.stroke(); g.lineWidth = 3; g.globalAlpha = .5; g.beginPath(); g.arc(0, 0, 40, 0, 6.283); g.stroke(); });   // ripple
    tile(668, 4, 64, () => { const r = g.createRadialGradient(0, 0, 0, 0, 0, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.4, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(-32, -32, 64, 64); });   // soft
    tile(740, 4, 64, () => dot(0, 0, 29, 1));   // round
    [...COLS, ...Array.from({ length: 10 }, (_, i) => String(i + 1))].forEach((txt, i) => tile(4 + (i % 14) * 72, 276 + ((i / 14) | 0) * 72, 64, () => {
      g.font = '900 46px Nunito, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 9; g.lineJoin = 'round'; g.strokeStyle = 'rgba(10,30,40,.75)'; g.strokeText(txt, 0, 2); g.fillStyle = '#fff0cc'; g.fillText(txt, 0, 2);
    }));
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 4; return FLAT = { tex, tiles };
}
const FOAM = 0, AIM = 1, RING = 2, SOFT = 3, ROUND = 4, GLYPH = 5;
const FLAT_VS = `
attribute vec4 aAt, aHow, aLife, aInk; uniform float uTime; uniform vec4 uTiles[${GLYPH + 20}]; varying vec2 vUv; varying vec4 vInk;
void main(){
  float k=aLife.y>0.?(uTime-aLife.x)/aLife.y:0.; if(k<0.||k>=1.||aLife.z<=0.){ gl_Position=vec4(2.,2.,2.,1.); vUv=vec2(0.); vInk=vec4(0.); return; }
  float e=k<.5?2.*k*k:1.-2.*(1.-k)*(1.-k), s=mix(aHow.y,aHow.z,e)*(1.+aHow.w*sin(uTime*6.)), r=aAt.w+aHow.x*uTime; vec2 q=position.xz*s; vec4 T=uTiles[int(aInk.a+.5)];
  vUv=T.xy+(position.xz+.5)*T.zw; vInk=vec4(aInk.rgb,mix(aLife.z,aLife.w,k));
  gl_Position=projectionMatrix*viewMatrix*vec4(aAt.x+q.x*cos(r)+q.y*sin(r),aAt.y,aAt.z-q.x*sin(r)+q.y*cos(r),1.); }`;
const FLAT_FS = `uniform sampler2D uTex; varying vec2 vUv; varying vec4 vInk; void main(){ vec4 c=texture2D(uTex,vUv); gl_FragColor=vec4(pow(c.rgb,vec3(.4545)),c.a)*vInk; }`;
class Flat {
  constructor(mat, n) {
    const g = new THREE.InstancedBufferGeometry(), buf = this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(n * 16), 16).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, -.5, -.5, 0, .5, .5, 0, .5, .5, 0, -.5], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
    ['aAt', 'aHow', 'aLife', 'aInk'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3;
  }
  put(i, { x, y, z, turn = 0, spin = 0, s0, s1 = s0, beat = 0, born = 0, life = 0, a0 = 1, a1 = a0, ink = [1, 1, 1], tile }) {
    this.buf.array.set([x, y, z, turn, spin, s0, s1, beat, born, life, a0, a1, ink[0], ink[1], ink[2], tile], i * 16); this.sent(i);
  }
  drop(i) { if (this.buf.array[i * 16 + 10]) { this.buf.array[i * 16 + 10] = 0; this.sent(i); } }
  sent(i) { this.buf.addUpdateRange(i * 16, 16); this.buf.needsUpdate = true; }
}

/* ---------------------------------------------------------------- the stage: a renderer, the sea and everything around the board.
   The placing and battle views take turns on one stage; the small "your sea" map has a simpler one of its own (no mirror, shadows, fort or gulls) */
const UP = V3(0, 1, 0), _v = V3(), _w = V3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _pl = new THREE.Plane(), _c4 = new THREE.Vector4(), _q4 = new THREE.Vector4();
const STAGES = [];
const stageFor = small => STAGES.find(s => s.small === small) || STAGES[STAGES.push(new Stage(small)) - 1];
const FLOATS = [[-5.45, -5.45], [5.45, -5.45], [-5.45, 5.45], [5.45, 5.45], [5.45, 0], [0, 5.45]];
/* one of many: the i-th copy goes to p, turned by r */
const put = (many, i, p, r) => many.setMatrixAt(i, _m.compose(p, _q.setFromEuler(r), _w.setScalar(1)));
const shown = (many, n) => { many.count = n; many.visible = n > 0; if (n) { const a = many.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, n * 16); a.needsUpdate = true; } };
class Stage {
  constructor(small) {
    this.small = small; this.views = []; this.view = null; this.fresh = true; this.reshade = false; this.n = 0; this.flashT = 0;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }), cv = this.canvas = r.domElement; cv.className = 'sea3d-cv';
    r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace;   // the shaders do both: see SHOW_GLSL
    r.shadowMap.enabled = !small; r.shadowMap.type = THREE.BasicShadowMap; r.shadowMap.autoUpdate = false; r.info.autoReset = false; r.debug.checkShaderErrors = ASKED.has('test');   // asking for errors makes the page wait; see `healthy`
    const none = new THREE.DataTexture(new Uint8Array(4), 1, 1); none.needsUpdate = true;
    const U = this.U = { uTime: { value: 0 }, uBreeze: { value: 0 }, uShown: { value: 1 }, uScale: { value: 500 }, uSunDir: { value: V3(-.42, .4, -.82).normalize() }, uDist: { value: none }, uMask: { value: none }, uWaves: { value: TILE.relief }, uFoam: { value: TILE.foam }, uNoise: { value: noiseTile() },
      uRefl: { value: none }, uMirror: { value: new THREE.Matrix4() }, uRefOn: { value: small ? 0 : 1 }, uShade: { value: null }, uShadeAt: { value: null }, uSkins: { value: skins(small ? 128 : 512) }, uMoves: { value: MOVES } };
    const sc = this.scene = new THREE.Scene(); sc.matrixWorldAutoUpdate = false;
    // light
    this.hemi = new THREE.HemisphereLight(0xdcebff, 0x2a6878, 1);
    const sun = this.sun = new THREE.DirectionalLight(0xfff0da, 2.7); sun.position.set(-7, 6.5, 5.5); sun.castShadow = !small;
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.025;
    sun.updateMatrixWorld(); sun.shadow.updateMatrices(sun); U.uShadeAt.value = sun.shadow.matrix;
    this.rim = new THREE.DirectionalLight(0xbfd6ff, 0.8); this.rim.position.set(-4, 2.5, -9);
    this.flash = new THREE.PointLight(0xffa040, 0, 7, 1.4);
    for (const l of [this.hemi, sun, this.rim, this.flash]) { l.layers.enable(1); sc.add(l); }   // layer 1 is what the water mirrors
    const skyMat = seen => new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uSunDir: U.uSunDir, uShown: seen ? U.uShown : { value: 0 } }, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false });
    this.envScene = new THREE.Scene(); this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(200, 48, 24), skyMat(false))); this.makeEnv(); sc.environmentIntensity = 0.8;
    this.mat = { paint: solid(U), many: solid(U), burnt: solid(U, { burnt: 1 }), good: solid(U, { alpha: .62 }), bad: solid(U, { alpha: .46, tint: 1 }) }; this.manyDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    const F = flatPictures(); this.flatMat = new THREE.ShaderMaterial({ uniforms: { uTex: { value: F.tex }, uTiles: { value: F.tiles }, uTime: U.uTime }, vertexShader: FLAT_VS, fragmentShader: FLAT_FS, transparent: true, depthWrite: false });
    // solid things are drawn first, then the water they hide, and the sky last and only when the horizon is in sight
    const cut = small ? 40 : 100, sheet = new THREE.PlaneGeometry(2, 2, cut, cut).rotateX(-Math.PI / 2), at = sheet.attributes.position;   // fine near the board, coarse towards the horizon
    for (let i = 0; i < at.count; i++) for (const k of ['X', 'Z']) { const u = at['get' + k](i); at['set' + k](i, 14 * u + 116 * u ** 5); }
    this.water = new THREE.Mesh(sheet, new THREE.ShaderMaterial({ uniforms: U, vertexShader: WATER_VS, fragmentShader: WATER_FS, defines: small ? { MAP: 1 } : {} })); this.water.frustumCulled = false; this.water.renderOrder = 1; sc.add(this.water);
    this.buoys = this.many(LIB.buoy, 6); sc.add(this.buoys);
    this.mcam = new THREE.PerspectiveCamera(); this.mcam.layers.set(1); this.gulls = [];
    if (!small) {
      this.sky = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2 + .2), skyMat(true)); this.sky.renderOrder = 2; sc.add(this.sky);
      this.mirror = new THREE.WebGLRenderTarget(4, 4, { samples: 4, colorSpace: THREE.SRGBColorSpace }); U.uRefl.value = this.mirror.texture;
      this.fort = this.mesh(LIB.fort, 'paint', true); this.fort.scale.setScalar(.92); sc.add(this.fort);
      this.row = this.mesh(LIB.rowboat); this.row.scale.setScalar(.64); sc.add(this.row);
      this.flock = this.many(LIB.gull, 5); this.flock.castShadow = false; this.flock.layers.set(0); sc.add(this.flock);
      for (let i = 0; i < 5; i++) this.gulls.push({ p: V3(), r: new THREE.Euler(), cx: rnd(-4, 4), cz: rnd(-9, -3), rad: rnd(2.5, 6), y: rnd(2.6, 4.2), sp: rnd(.2, .42) * (i % 2 ? 1 : -1), ph: rnd(0, 6.3) });
    }
    this.floats = FLOATS.map(([x, z], i) => ({ p: V3(x, 0, z), r: new THREE.Euler(), ph: i * 1.7 }));
    cv.addEventListener('webglcontextrestored', () => { this.makeEnv(); this.fresh = true; });   // phones may drop the picture while the game is in the background
  }
  makeEnv() {
    const pm = new THREE.PMREMGenerator(this.renderer); if (this.env) this.env.dispose();
    this.env = pm.fromScene(this.envScene, 0.02, 0.1, 500); this.scene.environment = this.env.texture; pm.dispose();
  }
  mesh(geo, how = 'paint', shaded = false) { const m = new THREE.Mesh(geo, this.mat[how]); m.castShadow = true; m.receiveShadow = shaded; m.layers.enable(1); return m; }
  many(geo, n) { const m = new THREE.InstancedMesh(geo, this.mat.many, n); m.customDepthMaterial = this.manyDepth; m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = true; m.layers.enable(1); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); return m; }
  /* a view comes on screen, or changes size: its picture is ready before the page is painted, so it never blinks */
  show(v) {
    if (this.view !== v) {
      if (this.view) this.view.root.visible = false;
      this.view = v; v.root.visible = true; v.host.insertBefore(this.canvas, v.host.firstChild); this.U.uDist.value = v.dist; this.U.uMask.value = v.mask;
    }
    v.fit(); v.advance(0); this.size(); this.scenery(v, 0); this.fresh = true; this.turn(); PACE.skip = 20;
  }
  hide(v) { if (this.view === v) { this.view = null; v.root.visible = false; } }
  /* as sharp as the quality level says. A full screen of water is a lot of pixels: big sharp screens get a few less */
  size(v = this.view) {
    const { dpr, px, mirror, shade, soft } = LEVELS[PACE.level], { w, h } = v, k = Math.min(devicePixelRatio || 1, this.small ? Math.min(dpr, 1.5) : dpr, Math.max(dpr > 1.2 ? 1 : 0, Math.sqrt(px / (w * h)))), size = [w, h, k].join();
    if (size !== this.sized) { this.sized = size; this.renderer.setDrawingBufferSize(w, h, k); }
    this.scale = h * k / (2 * Math.tan(THREE.MathUtils.degToRad(v.cam.fov) / 2)); this.fresh = true; if (this.small) return;
    if (mirror) { const q = Math.min(k * mirror, 1100 / w); if (this.mirror.samples !== soft) { this.mirror.samples = soft; this.mirror.dispose(); } this.mirror.setSize(Math.max(4, Math.round(w * q)), Math.max(4, Math.round(h * q))); }
    const s = this.sun.shadow; if (s.map && s.map.width === shade) return; if (s.map) { s.map.depthTexture.dispose(); s.map.dispose(); }
    const d = this.U.uShade.value = new THREE.DepthTexture(shade, shade, THREE.UnsignedShortType); d.compareFunction = THREE.LessEqualCompare; d.magFilter = d.minFilter = THREE.LinearFilter;
    s.mapSize.set(shade, shade); s.map = new THREE.WebGLRenderTarget(shade, shade, { depthTexture: d, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  }
  /* buoys, rowboat and gulls */
  scenery(v, dt) {
    const t = v.t, amp = reduced() ? .3 : 1;
    this.floats.forEach((b, i) => { b.p.y = .03 * amp * Math.sin(t * 1.9 + b.ph); b.r.z = .09 * amp * Math.sin(t * 1.3 + b.ph); put(this.buoys, i, b.p, b.r); }); shown(this.buoys, 6);
    if (this.flash.intensity) { this.flashT -= dt; this.flash.intensity = this.flashT > 0 ? this.flash.intensity * Math.pow(.02, dt) : 0; }
    if (this.small) return;
    const a = t * .15; this.row.position.set(6.9 + .55 * Math.cos(a), .02 * Math.sin(t * 2), 4.7 + .9 * Math.sin(a)); this.row.rotation.y = Math.atan2(-.9 * Math.cos(a), -.55 * Math.sin(a));
    this.gulls.forEach((q, i) => { const a = q.ph + t * q.sp; q.p.set(q.cx + Math.cos(a) * q.rad, q.y + .25 * Math.sin(t * .7 + q.ph), q.cz + Math.sin(a) * q.rad); q.r.y = -a - Math.sign(q.sp) * Math.PI / 2; put(this.flock, i, q.p, q.r); }); shown(this.flock, 5);
    const on = this.U.uRefOn, want = LEVELS[PACE.level].mirror ? 1 : 0; on.value = clamp(want, on.value - dt * .7, on.value + dt * .7);
  }
  /* one picture. The mirror takes every other turn, the shadows an odd one now and then: often only while something flies */
  turn() {
    const v = this.view, U = this.U, n = ++this.n, odd = n & 1, all = this.fresh, shade = !this.small && (all || (odd && (this.reshade || v.busy() || n % 8 === 3)));
    U.uTime.value = v.t; U.uBreeze.value = reduced() ? 0 : v.t; this.fresh = false; if (shade) this.reshade = false;
    this.draw(v.cam, !this.small && U.uRefOn.value > 0 && (all || !odd), shade);
  }
  draw(cam, mirror, shade) {
    const r = this.renderer, U = this.U; this.scene.updateMatrixWorld(); cam.updateMatrixWorld(); r.info.reset(); r.shadowMap.needsUpdate = !!shade;
    if (mirror) this.reflect(cam);
    // is the sky in the picture? Only if the view reaches beyond the edge of the water
    const over = x => { _v.set(x, 1, .5).unproject(cam).sub(cam.position); const k = _v.y < 0 ? -cam.position.y / _v.y : 1e9; return Math.max(Math.abs(cam.position.x + _v.x * k), Math.abs(cam.position.z + _v.z * k)) > 128; };
    if (this.sky) this.sky.visible = over(-1) || over(1);
    U.uShown.value = 1; U.uScale.value = this.scale; r.render(this.scene, cam);
  }
  /* what the sea mirrors: the same view from under the water, with everything below the surface cut away */
  reflect(cam) {
    const r = this.renderer, m = this.mcam, U = this.U, P = m.projectionMatrix, e = P.elements, back = _v.set(0, 0, -1).applyQuaternion(cam.quaternion); back.y = -back.y;
    m.up.set(0, 1, 0).applyQuaternion(cam.quaternion); m.up.y = -m.up.y;
    m.position.set(cam.position.x, -cam.position.y, cam.position.z); m.lookAt(back.add(m.position)); m.updateMatrixWorld();
    P.copy(cam.projectionMatrix); e[8] *= -1;   // the mirror's picture is flipped left to right
    U.uMirror.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(P).multiply(m.matrixWorldInverse);
    // tilt the near plane onto the water (oblique clipping)
    const pl = _pl.set(UP, 0).applyMatrix4(m.matrixWorldInverse), c = _c4.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), q = _q4.set((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1 - .002; e[14] = c.w; m.projectionMatrixInverse.copy(P).invert();
    U.uShown.value = 0; U.uScale.value = this.scale * this.mirror.height / this.canvas.height;
    r.setClearColor(0x000000, 0); r.setRenderTarget(this.mirror); r.render(this.scene, m); r.setRenderTarget(null); r.setClearColor(0x000000, 1);
  }
  /* Whatever may appear later is drawn once now, out of sight, while the harbor is on screen: no shader, model or picture has to be readied in the middle of a battle.
     If a game is on already, this goes on under the sea, one thing at a time */
  async rehearse() {
    const cam = new THREE.PerspectiveCamera(45, 1, .3, 500), away = { w: 96, h: 96, cam }, g = new THREE.Group(), cast = [], add = m => { m.visible = m.frustumCulled = false; g.add(m); cast.push(m); };
    const frame = () => new Promise(r => { const t = setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r); }); });
    cam.position.set(0, 13, 11); cam.lookAt(0, 0, 0); g.position.y = -6;
    for (const kit of this.small ? [LITE, LIB] : [LIB]) for (const k of KINDS) add(this.mesh(kit[k], 'paint', true)); for (const how of ['burnt', 'good', 'bad']) add(this.mesh(LIB.sloop, how, true));
    if (this.small) for (const kit of [LITE, LIB]) add(this.mesh(kit.rowboat)); else for (const k of ['tentacle', 'head', 'rowboat']) add(this.mesh(LIB[k]));
    for (const k of ['ball', 'chip', 'barrel', 'crate']) { const m = this.many(LIB[k], 1); m.setMatrixAt(0, _m.identity()); m.count = 1; add(m); }
    for (const v of this.views) for (const p of [v.addP, v.smkP]) { p.emit({ p: [0, -6, 0], life: .2, a0: 0 }); p.update(v.t); }
    this.scene.add(g); if (this.renderer.extensions.has('KHR_parallel_shader_compile')) await this.renderer.compileAsync(this.scene, cam); else this.renderer.compile(this.scene, cam);
    for (const m of cast) {
      m.visible = this.fresh = true;
      if (this.view) { await frame(); await frame(); } else { for (const v of this.views) v.root.visible = true; this.size(away); this.draw(cam, !this.small, !this.small); await frame(); }
      m.visible = false;
    }
    this.scene.remove(g); for (const m of cast) if (m.isInstancedMesh) m.dispose(); for (const v of this.views) v.root.visible = v === this.view;
  }
  /* did this phone accept every shader? */
  healthy() { const r = this.renderer, gl = r.getContext(); return gl.isContextLost() || r.info.programs.every(p => gl.getProgramParameter(p.program, gl.LINK_STATUS)); }
}

/* ---------------------------------------------------------------- view: one board, its ships, and what happens on it */
const FIRE = [[1, .85, .4], [1, .45, .08], [.9, .18, .03]];
const AXES = 100, RINGS = 120, DISCS = 136, AIMING = 148;   // places in the list of flat things; the first hundred are the squares
class View {
  constructor(host, o = {}) {
    this.host = host; this.o = o; this.small = !!o.small; this.war = !!o.war && !this.small; this.kit = this.small ? LITE : LIB;
    const S = this.stage = stageFor(this.small), root = this.root = new THREE.Group(); root.visible = false; S.scene.add(root); S.views.push(this);
    this.fx = document.createElement('div'); this.fx.className = 'sea3d-fx'; host.appendChild(this.fx);
    this.cam = new THREE.PerspectiveCamera(32, 1, 0.3, 500);
    this.dist = new THREE.DataTexture(new Uint8Array(40 * 40 * 4), 40, 40); this.dist.magFilter = this.dist.minFilter = THREE.LinearFilter;
    this.mask = new THREE.DataTexture(new Uint8Array(100 * 4), 10, 10); this.mask.magFilter = this.mask.minFilter = THREE.NearestFilter;
    this.layer = new THREE.Group(); root.add(this.layer);
    this.flat = new Flat(S.flatMat, AIMING + 1); root.add(this.flat.mesh);
    for (let i = 0; i < 10; i++) { this.flat.put(AXES + i, { x: i - 4.5, y: .08, z: -5.4, s0: .46, tile: GLYPH + i }); this.flat.put(AXES + 10 + i, { x: -5.38, y: .08, z: i - 4.5, s0: .46, tile: GLYPH + 10 + i }); }
    const T = textures(), n = this.small ? 900 : 2600; this.addP = new Sparks(S.U, n, T.soft, true); this.smkP = new Sparks(S.U, n, T.puff, false);
    this.iron = S.many(LIB.ball, 12); this.chips = S.many(LIB.chip, 96); this.casks = S.many(LIB.barrel, 40); this.boxes = S.many(LIB.crate, 40);
    root.add(this.addP.obj, this.smkP.obj, this.iron, this.chips, this.casks, this.boxes);
    this.balls = []; this.anims = []; this.debris = []; this.fires = new Map(); this.floats = new Map(); this.markers = new Map(); this.ships = new Map(); this.pending = new Map();
    this.survivors = []; this.krakens = []; this.labels = []; this.isles = null; this.flags = null; this.move = null; this.ring = 0;
    if (this.war) this.flags = { near: this.flagship('frigate'), far: this.flagship('galleon') };
    this.state = null; this.key = null; this.gen = 0; this.sinking = 0; this.hover = null; this.shake = 0; this.t = 0; this.w = this.h = 0; this.visible = false;
    this.raycaster = new THREE.Raycaster(); this.plane = new THREE.Plane(V3(0, 1, 0), 0);
    this.bindInput(); new ResizeObserver(() => this.resize()).observe(host); start();
  }
  get renderer() { return this.stage.renderer; }
  /* something moves fast enough to want its shadow kept up */
  busy() { return !!(this.balls.length || this.debris.length || this.krakens.length || this.diving > 0); }
  flagship(kind) {
    const g = new THREE.Group(), bob = this.stage.mesh(LIB[kind], 'paint', true); g.add(bob); g.scale.setScalar(kind === 'galleon' ? 1.05 : 1.14); this.root.add(g);
    return { g, bob, kind, ph: Math.random() * 6, kick: 0, n: 0 };
  }
  survive(x, z) {
    if (this.small) return;
    const g = this.stage.mesh(this.kit.rowboat), dir = V3(x > 0 ? 1 : -1, 0, .45).normalize(); g.scale.setScalar(.42); g.position.set(x, 0, z + .55); g.rotation.y = Math.atan2(-dir.z, dir.x); this.root.add(g);
    this.survivors.push({ g, dir, t: 0 });
  }
  kraken(x, z, L, d) {
    if (this.small || reduced()) return;
    const g = new THREE.Group(), h = (L - 1) / 2 + .7, arms = [];
    g.position.set(x, 0, z); this.root.add(g);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * 6.283 + .5, u = Math.cos(a) * h, w = Math.sin(a) * 1.05, px = d ? w : u, pz = d ? u : w;
      const m = this.stage.mesh(LIB.tentacle); m.position.set(px, -3, pz); m.rotation.y = Math.atan2(pz, -px); m.scale.setScalar(rnd(.75, 1.05)); g.add(m); arms.push(m);
      if (i % 2) this.after(.15 + i * .1, () => { if (g.parent) this.splash(x + px, z + pz); });
    }
    const head = this.stage.mesh(LIB.head); head.rotation.y = -Math.PI / 2; head.position.set(0, -2, d ? -(h + .5) : -1.7); g.add(head);
    this.krakens.push({ g, arms, head, t: 0 });
  }
  rise(dt) {
    const up = (t, from, dur) => ease(clamp((t - from) / dur, 0, 1));
    for (let i = this.krakens.length - 1; i >= 0; i--) {
      const K = this.krakens[i]; K.t += dt;
      K.arms.forEach((m, j) => { m.position.y = -3 + 2.85 * up(K.t, j * .09, 1.1) * (1 - up(K.t, 5 + j * .05, 1.3)); });
      K.head.position.y = -2 + 1.8 * up(K.t, .5, 1.2) * (1 - up(K.t, 4.8, 1.2)) + Math.sin(K.t * 3) * .04;
      if (K.t > 6.8) { this.root.remove(K.g); this.krakens.splice(i, 1); }
    }
  }
  /* the square under a finger or the mouse, or null */
  cell(e) {
    const r = this.host.getBoundingClientRect(), p = V3();
    this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.cam);
    if (!this.raycaster.ray.intersectPlane(this.plane, p)) return null;
    const x = Math.floor(p.x + 5), z = Math.floor(p.z + 5); return x >= 0 && x < 10 && z >= 0 && z < 10 ? z * 10 + x : null;
  }
  bindInput() {
    const el = this.host; if (!this.small) el.style.touchAction = 'none';   // a finger on the sea plays: it never scrolls or zooms the page
    const hover = (c, how) => { if (c !== this.hover) { this.hover = c; this.paintMask(); this.o.onHover && this.o.onHover(c, how); } };
    // A finger taps, or slides to the right square: the marker follows it, and lifting it chooses that square. A mouse clicks, and drags ships too (o.grab)
    let from = null, slid = false, hold = false, x0 = 0, y0 = 0, how = 'mouse';
    el.addEventListener('pointerdown', e => {
      if (!e.isPrimary) return; how = e.pointerType === 'mouse' ? 'mouse' : 'touch'; hold = how === 'touch' || (!!this.o.grab && !e.button); slid = false; x0 = e.clientX; y0 = e.clientY;
      const c = this.cell(e); from = hold ? (c == null ? -1 : c) : null; if (hold) try { el.setPointerCapture(e.pointerId); } catch (x) { /* already gone */ }
    });
    el.addEventListener('pointermove', e => {
      if (!e.isPrimary) return; const c = this.cell(e);
      if (from != null && !slid && c !== from && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) { slid = true; this.o.onDrag && this.o.onDrag(from); }
      hover(c, how);
    });
    el.addEventListener('pointerup', e => {
      if (!e.isPrimary || from == null) return; const c = this.cell(e), was = slid; from = null;
      if (was) this.o.onDrop && this.o.onDrop(c); else if (c != null && this.o.onPick) this.o.onPick(c, how);
    });
    el.addEventListener('pointercancel', () => { if (from != null && slid) this.o.onDrop && this.o.onDrop(null); from = null; hover(null); });
    el.addEventListener('pointerleave', () => hover(null));
    el.addEventListener('click', e => { if (hold) return; const c = this.cell(e); if (c != null && this.o.onPick) this.o.onPick(c, 'mouse'); });
  }
  resize() {
    this.w = this.host.clientWidth; this.h = this.host.clientHeight; this.visible = this.w > 0 && this.h > 0;
    if (!this.visible) return this.stage.hide(this);
    if (this.small) this.detail(this.w < 300 ? LITE : LIB);
    this.stage.show(this);
  }
  /* the small map draws simpler ships and islands, and the real ones when it is opened */
  detail(kit) {
    if (kit === this.kit) return; this.kit = kit; for (const { userData: u } of this.ships.values()) u.bob.geometry = kit[KINDS[u.i]]; for (const s of this.survivors) s.g.geometry = kit.rowboat;
    const isl = this.isl; if (isl && isl !== '-') { this.isl = null; this.islands(isl.split(',').map(Number)); }
  }
  place(look, dist, tilt, yaw) {
    const s = Math.sin(tilt);
    this.cam.position.set(look.x + dist * s * Math.sin(yaw), look.y + dist * Math.cos(tilt), look.z + dist * s * Math.cos(yaw));
    this.cam.lookAt(look);
  }
  /* The board as large as the controls leave room for, in the middle of the screen. The host's CSS padding is the room the controls take. */
  fit() {
    const cam = this.cam, w = this.w || 1, h = this.h || 1, a = w / h, up = a < 1.2;
    const css = getComputedStyle(this.host), [pt, pr, pb, pl] = ['Top', 'Right', 'Bottom', 'Left'].map(k => parseFloat(css['padding' + k]) || 0);
    cam.aspect = a; cam.fov = up && !this.small ? clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(.27) / a)), 32, 60) : 32;   // a screen held upright gets a taller lens: same board, more sea above and below
    cam.clearViewOffset(); cam.updateProjectionMatrix();
    const look = this.look = V3(0, 0, .15), frame = [], all = [], P = V3;
    for (const x of [-5.02, 5.02]) for (const z of [-5.02, 5.02]) frame.push(P(x, 0, z));
    for (const x of [-5.55, 5.55]) all.push(P(x, 0, -5.62), P(x, 0, 4.75)); for (const x of [-5.1, 5.1]) all.push(P(x, 0, up ? 5.2 : 5.62));
    if (!this.war) for (const x of [-4.8, 4.8]) all.push(P(x, 1, -4.6));   // masts of the back row
    const box = pts => { const b = [1e9, 1e9, -1e9, -1e9]; for (const p of pts) { const q = p.clone().project(cam), x = (q.x + 1) / 2 * w, y = (1 - q.y) / 2 * h; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } return b; };
    // as near as the room allows. Returns the height left over
    let far = 0; const near = tilt => {
      let lo = 5, hi = 120;
      for (let i = 0; i < 24; i++) {
        const d = (lo + hi) / 2; this.place(look, d, tilt, 0); cam.updateMatrixWorld();
        const b = box(all); if (b[2] - b[0] < w - pl - pr && b[3] - b[1] < h - pt - pb) hi = d; else lo = d;
      }
      far = hi; this.place(look, hi, tilt, 0); cam.updateMatrixWorld(); const b = box(all); return h - pt - pb - (b[3] - b[1]);
    };
    // a low, sideways look where the height is the limit; more from above where the width is, so the squares grow to fill the height
    let t0 = this.small ? .52 : up ? .42 : .46, t1 = this.small ? .52 : up ? .42 : this.war ? .76 : .68;
    if (near(t1) > 2 && t1 > t0) { for (let i = 0; i < 9; i++) { const t = (t0 + t1) / 2; if (near(t) > 2) t1 = t; else t0 = t; } near(t1); }
    this.tilt = t1; this.baseDist = far;
    // slide the picture until the frame is centred, or as near to it as the controls allow
    const f = box(frame), b = box(all), slide = (mid, size, from, to, lo2, hi2) => clamp(size / 2 - mid, lo2 - from, Math.max(lo2 - from, hi2 - to));
    cam.setViewOffset(w, h, -slide((f[0] + f[2]) / 2, w, b[0], b[2], pl, w - pr), -slide((f[1] + f[3]) / 2, h, b[1], b[3], pt, h - pb), w, h);
    const fort = this.stage.fort; if (fort) { const side = this.war && !up ? 1 : -1; fort.position.set(7.3 * side, 0, -6.6); fort.rotation.y = -.42 * side; }   // clear of the small map in the corner
    // the two flagships: beside the board, or above and below it on a screen held upright
    if (this.flags) for (const [k, x, z, ry] of up ? [['near', -.1, 6.95, Math.PI + .1], ['far', -.3, -7.4, .1]] : [['near', -6.75, 1.5, Math.PI / 2 + .1], ['far', 6.75, -.5, -Math.PI / 2 - .1]]) { const g = this.flags[k].g; g.position.set(x, 0, z); g.rotation.y = ry; }
    this.camera(0);
  }
  /* camera moves: dips toward the action and returns to the tactical view */
  cine(m) { if (!reduced() && !this.small) this.move = Object.assign({ t: 0, zoom: 0, tilt: 0, yaw: 0, look: this.look }, m); }
  camera(dt) {
    let look = this.look, dist = this.baseDist, tilt = this.tilt, yaw = reduced() ? 0 : Math.sin(this.t * .17) * .028;
    const m = this.move;
    if (m) {
      m.t += dt; const u = m.t / m.dur;
      if (u >= 1) this.move = null; else {
        const k = m.intro ? 1 - ease(clamp((u - .25) / .75, 0, 1)) : ease(clamp(u / .3, 0, 1)) * ease(clamp((1 - u) / .35, 0, 1));
        look = _w.copy(look).lerp(m.look, k); dist *= 1 - m.zoom * k; tilt += m.tilt * k; yaw += (m.yaw + (m.intro ? u * .35 : 0)) * k;
      }
    }
    this.place(look, dist, tilt, yaw);
    if (this.shake > 0.001) { this.shake *= Math.pow(0.004, dt); this.cam.position.x += rnd(-1, 1) * this.shake; this.cam.position.y += rnd(-1, 1) * this.shake; }
  }
  /* --------- state */
  update(s) {
    if (!LIB) return;
    const key = s.key || '';
    if (key !== this.key) { this.clearBoard(); this.key = key; this.firstPaint = true; const game = key.split(':')[0]; if (!this.small && game && game !== this.game) { this.game = game; this.wantIntro = true; } }
    this.state = s; this.islands([...new Set(s.isl || [])]);
    // ships
    const want = new Map();
    for (const sh of s.ships || []) want.set(sh.i, sh);
    for (const [i, o] of this.ships) { const w = want.get(i); if (!w || w.v !== o.userData.v || !!w.sunk !== o.userData.sunk) { if (!(w && w.sunk && !o.userData.sunk && this.pendingSink(i))) { this.layer.remove(o); this.ships.delete(i); } } }
    for (const [i, w] of want) if (!this.ships.has(i)) {
      if (w.sunk && this.pendingSink(i)) continue; // wreck shows when the ball lands
      this.ships.set(i, this.addShip(i, w.v, !!w.sunk, !this.firstPaint && w.sunk));
    }
    // the ship in the hand
    const gh = s.ghost, k = gh ? `${gh.i}:${gh.v}:${gh.ok}` : null;
    if (this.ghost && this.ghost.userData.k !== k) { this.layer.remove(this.ghost); this.ghost = null; }
    if (gh && !this.ghost) { this.ghost = this.addShip(gh.i, gh.v, false, false, gh.ok ? 'good' : 'bad'); this.ghost.userData.k = k; }
    // marks
    const mk = new Map(s.mk || []);
    for (const c of this.markers.keys()) if (!mk.has(c)) this.dropMark(c);
    for (const [c, m] of mk) { const cur = this.markers.get(c); if (cur === m || this.pending.has(c) || (this.sinking && cur === 'h' && m === 's')) continue; this.setMark(c, m); }
    this.paintMask();
    this.firstPaint = false; this.stage.reshade = true;
  }
  pendingSink(i) { for (const p of this.pending.values()) if (p.sunk && p.sunk.some(s => s.i === i)) return true; return false; }
  clearBoard() {
    this.layer.clear(); this.isles = this.ghost = null; this.isl = '-'; this.ships.clear(); this.pending.clear(); for (const c of [...this.markers.keys()]) this.dropMark(c);
    for (const b of [...this.survivors, ...this.krakens]) this.root.remove(b.g);
    this.balls = []; this.debris = []; this.survivors = []; this.krakens = []; this.gen++; this.sinking = this.diving = 0; for (let i = RINGS; i < AIMING; i++) this.flat.drop(i);
  }
  /* a board's islands are one mesh. The water needs to know how far each spot is from land */
  islands(isl) {
    const sig = isl.sort((a, b) => a - b).join(); if (sig === this.isl) return; this.isl = sig;
    if (this.isles) this.layer.remove(this.isles); this.isles = null; if (isl.length) this.layer.add(this.isles = this.stage.mesh(landFor(sig, isl, this.kit), 'paint', true));
    const D = this.dist.image.data, pts = isl.map(cellXZ);
    for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) {
      const x = (i + 0.5) / 4 - 5, z = (j + 0.5) / 4 - 5; let best = 9;
      for (const [px, pz] of pts) { const dx = Math.max(0, Math.abs(x - px) - 0.12), dz = Math.max(0, Math.abs(z - pz) - 0.12); best = Math.min(best, Math.hypot(dx, dz)); }
      D[(j * 40 + i) * 4] = clamp(best / 3 * 255, 0, 255);
    }
    this.dist.needsUpdate = true;
  }
  addShip(i, v, sunk, animate, how = sunk ? 'burnt' : 'paint') {
    const L = LEN[i], d = v & 1, h = (L - 1) / 2, [x0, z0] = cellXZ(v >> 1), x = x0 + (d ? 0 : h), z = z0 + (d ? h : 0), outer = new THREE.Group(), bob = this.stage.mesh(this.kit[KINDS[i]], how, true);
    outer.position.set(x, 0, z); outer.rotation.y = d ? -Math.PI / 2 : 0; outer.add(bob); if (this.stage.mat[how].transparent) bob.castShadow = false;
    outer.userData = { i, v, sunk, bob, ph: Math.random() * 6.28, L };
    if (sunk) {
      const lay = k => { bob.position.y = -.22 * k; bob.rotation.x = .26 * k; bob.rotation.z = -.1 * k; };
      if (animate) { this.diving = 2.9; this.anims.push({ t: 0, dur: 2.8, f: k => lay(ease(k)) }); this.survive(x, z); this.kraken(x, z, L, d); } else lay(1);
    }
    this.layer.add(outer); return outer;
  }
  dropMark(c) { this.markers.delete(c); this.fires.delete(c); this.floats.delete(c); this.flat.drop(c); }
  setMark(c, m) {
    this.dropMark(c); this.markers.set(c, m); const [x, z] = cellXZ(c);
    if (m === 'm') return this.flat.put(c, { x, y: .045, z, turn: rnd(0, 6.28), spin: .15, s0: .78, a0: .85, tile: FOAM });
    const deck = this.shipAt(c); this.fires.set(c, { y: deck ? .2 : .06, smoke: m === 's', acc: 0 }); if (deck) return;
    this.floats.set(c, { cask: Math.random() < .5, p: V3(x + rnd(-.18, .18), .02, z + rnd(-.18, .18)), r: new THREE.Euler(rnd(-.4, .4), rnd(0, 6), rnd(-.4, .4)) });
    this.flat.put(c, { x, y: .04, z, s0: .7, a0: .35, ink: [.1, .06, .03], tile: SOFT });
  }
  shipAt(c) { for (const o of this.ships.values()) { const { i, v, sunk } = o.userData; if (sunk) continue; const L = LEN[i], s = v >> 1, d = v & 1; for (let k = 0; k < L; k++) if (s + (d ? k * 10 : k) === c) return o; } return null; }
  pattern(c) { const s = this.state; if (c == null || !s) return []; const w = s.weap | 0, x = c % 10, y = (c / 10) | 0, o = [];
    if (w === 1) { for (const q of [c - 1, c, c + 1]) if (q >= 0 && q < 100 && ((q / 10) | 0) === y) o.push(q); }
    else if (w === 2) { for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && X < 10 && Y >= 0 && Y < 10) o.push(Y * 10 + X); } }
    else o.push(c);
    return o; }
  paintMask() {
    const s = this.state || {}, M = this.mask.image.data; M.fill(0);
    const isl = new Set(s.isl || []), mk = new Map(s.mk || []);
    for (const c of s.spot || []) M[c * 4 + 2] = 255;
    const c = s.aimCell != null ? s.aimCell : this.hover;
    let show = false;
    if (s.aim && c != null) {
      const cells = this.pattern(c).filter(q => !isl.has(q));
      const ok = (s.weap | 0) === 0 ? !mk.has(c) && !isl.has(c) : cells.length > 0;
      for (const q of cells) M[q * 4 + (ok ? 1 : 0)] = 255;
      show = ok && (s.weap | 0) === 0;
    }
    if (s.ghost == null && s.placing && this.hover != null) M[this.hover * 4 + 1] = 140;
    this.mask.needsUpdate = true;
    if (show) { const [x, z] = cellXZ(c); this.flat.put(AIMING, { x, y: .07, z, spin: .9, s0: 1.25, beat: .06, tile: AIM }); } else this.flat.drop(AIMING);
    this.host.style.cursor = s.aim && c != null ? 'crosshair' : s.placing ? 'pointer' : 'default';
  }
  /* --------- battle effects */
  shot(sh) {
    // sh: {cells:[c], res:{c:'h'|'m'}, sunk:[{i,v}], from:'near'|'far', kind, delay}
    const kind = sh.kind | 0;
    if (kind === 2) return this.spyglass(sh);
    for (const c of sh.cells) this.pending.set(c, sh);
    if (sh.sunk && sh.sunk.length) this.sinking++;
    const T0 = sh.cells.length, gen = this.gen;
    sh.cells.forEach((c, n) => this.after((sh.delay || 0) + n * 0.16, () => { if (gen === this.gen) this.launch(c, sh, n === T0 - 1, n); }));
  }
  after(sec, f) { this.anims.push({ t: 0, dur: sec, f: null, done: f }); }
  light(p, power, sec) { const S = this.stage; if (!this.visible) return; S.flash.position.copy(p); S.flash.intensity = power; S.flashT = sec; }
  muzzle(p, dir) {
    this.light(p, 45, .35);
    for (let k = 0; k < 14; k++) { const s = rnd(1.5, 5); this.addP.emit({ p: [p.x, p.y, p.z], v: [dir.x * s + rnd(-.5, .5), rnd(-.3, .6), dir.z * s + rnd(-.5, .5)], drag: 5, life: rnd(.1, .28), c0: [1, .68, .22], c1: [.9, .18, .02], a0: .85, a1: 0, s0: rnd(.35, .85), s1: .18 }); }
    for (let k = 0; k < 22; k++) { const s = rnd(.4, 2.6); this.smkP.emit({ p: [p.x + dir.x * .15, p.y, p.z + dir.z * .15], v: [dir.x * s + rnd(-.25, .25), rnd(-.05, .5), dir.z * s + rnd(-.25, .25)], drag: 2.1, life: rnd(1.1, 2.4), c0: [.45, .41, .37], c1: [.27, .26, .28], a0: .6, a1: 0, s0: rnd(.4, .75), s1: rnd(1.7, 2.7) }); }
  }
  launch(c, sh, last, n) {
    const [tx, tz] = cellXZ(c), far = sh.from === 'far', F = this.flags && this.flags[far ? 'far' : 'near'];
    let from;
    if (F) {
      const guns = LIB[F.kind].userData.muzzles.filter(m => m.z > 0), at = k => F.bob.localToWorld(guns[k % guns.length].clone());
      F.n += 1; const N = F.n; from = at(N);
      if (!n) { const dir = V3(0, 0, 1).applyQuaternion(F.g.quaternion); [0, 2, 4].forEach((o, j) => { const go = () => { F.kick = 1; this.muzzle(at(N + o), dir); }; if (j && !reduced()) this.after(j * .11, go); else if (!j) go(); }); }
    } else from = V3(tx * 0.4 + rnd(-1.2, 1.2), 2.2, far ? -9.5 : 9.5);
    const to = V3(tx, 0.05, tz), dist = from.distanceTo(to), dur = (0.85 + dist * 0.035) * (reduced() ? 0.7 : 1), peak = 1.3 + dist * 0.11;
    if (!n) {
      this.o.sfx && this.o.sfx(far ? 'boom' : 'cannon', { pan: from.x / 9 });
      const mid = F ? V3((from.x + tx) * .42, .7, (from.z + tz) * .5) : V3(tx * .6, .3, tz * .6);
      this.cine({ look: mid, zoom: .24, tilt: .3, yaw: F ? (far ? -.34 : .34) : 0, dur: dur + 1.25 });
    }
    this.o.sfx && this.o.sfx('whistle', { delay: dur * 0.3, dur: dur * 0.7, far });
    let slot = 0; while (this.balls.some(b => b.slot === slot)) slot++;
    if (slot < AIMING - DISCS) this.balls.push({ slot, p: from.clone(), from, to, dur, peak, t: 0, c, sh, last, trail: 0 }); else this.impact({ c, sh, last });
  }
  impact({ c, sh, last }) {
    const res = (sh.res && sh.res[c]) || 'm', [x, z] = cellXZ(c), m = this.state && new Map(this.state.mk || []).get(c);
    this.pending.delete(c); this.stage.reshade = true;
    if (res === 'm') this.splash(x, z); else this.explode(x, z, 1);
    if (m) this.setMark(c, m);
    if (sh.cells.length === 1) this.label(c, res === 'm' ? 'Splash' : 'Hit!', res === 'm' ? 'miss' : 'hit');
    else if (last) { const hits = sh.cells.filter(q => (sh.res || {})[q] === 'h').length; this.label(sh.cells[(sh.cells.length / 2) | 0], hits ? (hits > 1 ? hits + ' hits!' : 'Hit!') : 'Splash', hits ? 'hit' : 'miss'); }
    this.o.sfx && this.o.sfx(res === 'm' ? 'splash' : 'hit', { pan: x / 6 });
    const gen = this.gen;
    if (last && sh.sunk && sh.sunk.length) this.after(0.25, () => {
      if (gen !== this.gen) return; this.sinking = Math.max(0, this.sinking - 1);
      sh.sunk.forEach((s, n) => {
        const L = LEN[s.i], d = s.v & 1, h = (L - 1) / 2, [x0, z0] = cellXZ(s.v >> 1), mx = x0 + (d ? 0 : h), mz = z0 + (d ? h : 0);
        const old = this.ships.get(s.i); if (old) this.layer.remove(old); this.ships.set(s.i, this.addShip(s.i, s.v, true, true));
        for (let k = 0; k < L; k++) this.after(k * 0.12, () => this.explode(x0 + (d ? 0 : k), z0 + (d ? k : 0), 0.8));
        this.labelAt(mx, mz, 'Sunk!', 'sunk'); this.bubbles(mx, mz, L);
        if (!n) this.cine({ look: V3(mx, .5, mz), zoom: .36, tilt: .4, yaw: .3, dur: 5.2 });
      });
      this.o.sfx && this.o.sfx('sink', {});
      this.shake = Math.max(this.shake, 0.22);
      if (this.state) this.update(this.state);   // marks on the wreck now read as sunk
    });
  }
  splash(x, z) {
    const n = reduced() ? 30 : 80;
    for (let k = 0; k < n; k++) { const a = rnd(0, 6.283), r = rnd(0, .14), col = k < 34, up = col ? rnd(3, 5.2) : rnd(1.4, 2.6);
      this.smkP.emit({ p: [x + Math.cos(a) * r, .06, z + Math.sin(a) * r], v: [Math.cos(a) * (col ? rnd(.1, .5) : rnd(.6, 1.4)), up, Math.sin(a) * (col ? rnd(.1, .5) : rnd(.6, 1.4))], g: 8, life: rnd(.7, 1.1), c0: [.96, 1, 1], c1: [.75, .92, 1], a0: 1, a1: 0, s0: rnd(.14, .3), s1: rnd(.3, .5), drag: .35 }); }
    for (let k = 0; k < 22; k++) { const a = rnd(0, 6.283); this.smkP.emit({ p: [x, .06, z], v: [Math.cos(a) * rnd(1.2, 2.4), rnd(.3, .9), Math.sin(a) * rnd(1.2, 2.4)], g: 3, life: rnd(.6, .9), c0: [1, 1, 1], a0: .9, a1: 0, s0: .2, s1: .45, drag: 2.5 }); }
    this.ripple(x, z, [1, 1, 1], 1.6); this.after(0.15, () => this.ripple(x, z, [.91, .98, 1], 1.1));
  }
  ripple(x, z, ink, size) { this.flat.put(RINGS + this.ring++ % (DISCS - RINGS), { x, y: .05, z, s0: .2, s1: .2 + size, born: this.t, life: 1.1, a0: .9, a1: 0, ink, tile: RING }); }
  explode(x, z, power) {
    const n = Math.round((reduced() ? 18 : 40) * power);
    this.light(_v.set(x, .7, z), 60 * power, .45);
    for (let k = 0; k < 5; k++) this.addP.emit({ p: [x, .25, z], v: [rnd(-.3, .3), rnd(.3, 1), rnd(-.3, .3)], life: .28, c0: [1, .78, .4], c1: [1, .35, .08], a0: .85, a1: 0, s0: .9 * power, s1: 1.7 * power });
    for (let k = 0; k < n; k++) { const a = rnd(0, 6.283), sp = rnd(.4, 2.2) * power;
      this.addP.emit({ p: [x + rnd(-.1, .1), rnd(.1, .3), z + rnd(-.1, .1)], v: [Math.cos(a) * sp, rnd(.8, 2.4) * power, Math.sin(a) * sp], g: 1.2, drag: 2.2, life: rnd(.4, .9), c0: FIRE[k % 3], c1: [.5, .08, .02], a0: 1, a1: 0, s0: rnd(.4, .75) * power, s1: rnd(.08, .2) }); }
    for (let k = 0; k < n * .6; k++) { const a = rnd(0, 6.283), sp = rnd(2, 5) * power;
      this.addP.emit({ p: [x, .25, z], v: [Math.cos(a) * sp, rnd(1.5, 4.5), Math.sin(a) * sp], g: 9, drag: .6, life: rnd(.4, .9), c0: [1, .9, .5], c1: [1, .4, .1], a0: 1, a1: 0, s0: .07, s1: .03 }); }
    for (let k = 0; k < n * .5; k++) { const a = rnd(0, 6.283);
      this.smkP.emit({ p: [x + rnd(-.2, .2), rnd(.2, .5), z + rnd(-.2, .2)], v: [Math.cos(a) * rnd(.1, .5) + .25, rnd(.5, 1.3), Math.sin(a) * rnd(.1, .5) - .1], drag: .8, life: rnd(1.8, 3), c0: [.2, .18, .17], c1: [.45, .44, .43], a0: .8, a1: 0, s0: rnd(.45, .75) * power, s1: rnd(1.3, 2) * power }); }
    for (let k = 0; k < 8 * power; k++) { const a = rnd(0, 6.283), sp = rnd(1, 3); if (this.debris.length > 95) this.debris.shift();   // splinters
      this.debris.push({ p: V3(x, .3, z), r: new THREE.Euler(), v: V3(Math.cos(a) * sp, rnd(2, 4.5), Math.sin(a) * sp), w: V3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), t: 0 }); }
    this.ripple(x, z, [1, .85, .63], 1.2 * power);
    this.shake = Math.max(this.shake, reduced() ? 0 : 0.12 * power);
  }
  bubbles(x, z, L) {
    let n = 0; const tick = () => { if (n++ > 22) return; for (let k = 0; k < 3; k++) this.smkP.emit({ p: [x + rnd(-L / 2, L / 2) * .8, .05, z + rnd(-.3, .3)], v: [0, rnd(.2, .5), 0], life: rnd(.5, .9), c0: [.85, .97, 1], a0: .7, a1: 0, s0: .05, s1: .16 }); this.after(0.12, tick); };
    tick();
  }
  spyglass(sh) {
    const [x, z] = cellXZ(sh.cells[(sh.cells.length / 2) | 0]);
    for (let k = 0; k < 3; k++) this.after(k * 0.18, () => this.ripple(x, z, [1, .83, .3], 3.4));
    for (let k = 0; k < 40; k++) { const a = rnd(0, 6.283), r = rnd(0, 1.5); this.addP.emit({ p: [x + Math.cos(a) * r, .1, z + Math.sin(a) * r], v: [0, rnd(.3, 1), 0], life: rnd(.6, 1.2), c0: [1, .85, .35], c1: [1, .6, .1], a0: .9, a1: 0, s0: .12, s1: .03 }); }
    this.o.sfx && this.o.sfx('spy', {});
  }
  label(c, txt, cls) { const [x, z] = cellXZ(c); this.labelAt(x, z, txt, cls); }
  labelAt(x, z, txt, cls) {
    const el = document.createElement('div'), word = el.appendChild(document.createElement('div')); el.className = 'fxp'; word.className = 'fxl ' + cls; word.textContent = txt;
    this.fx.appendChild(el); const L = { el, p: V3(x, 0.5, z) }; this.labels.push(L); this.pin(L);
    setTimeout(() => { el.remove(); this.labels.splice(this.labels.indexOf(L), 1); }, 1500);
  }
  pin(L) { const v = _v.copy(L.p).project(this.cam); L.el.style.transform = `translate(${((v.x + 1) / 2 * this.w).toFixed(1)}px,${((1 - v.y) / 2 * this.h).toFixed(1)}px)`; }
  /* --------- time passes. Out of sight, only what is still under way goes on */
  advance(dt) {
    if (!this.visible && !this.anims.length && !this.balls.length) return;
    const t = this.t += dt, amp = reduced() ? .3 : 1; this.addP.now.value = this.smkP.now.value = t; if (this.diving > 0) this.diving -= dt;
    if (this.wantIntro && this.visible) { this.wantIntro = false; this.cine(this.flags ? this.cam.aspect < 1.2 ? { intro: true, look: V3(.2, 1.2, 6.6), zoom: .5, tilt: .5, yaw: .55, dur: 5 } : { intro: true, look: V3(-5.6, 1.25, 1), zoom: .52, tilt: .56, yaw: 1.02, dur: 5 } : { intro: true, look: V3(0, .9, -.4), zoom: .3, tilt: .5, yaw: -.6, dur: 4.2 }); }
    for (let i = this.anims.length - 1; i >= 0; i--) { const a = this.anims[i], k = Math.min(1, (a.t += dt) / a.dur); a.f && a.f(k); if (k >= 1) { this.anims.splice(i, 1); a.done && a.done(); } }
    // cannonballs
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i], k = Math.min(1, (b.t += dt) / b.dur), p = b.p.copy(b.from).lerp(b.to, k); p.y += b.peak * 4 * k * (1 - k) * (1 - 0.15 * k);
      b.trail += dt; if (b.trail > 0.016) { b.trail = 0; this.addP.emit({ p: [p.x, p.y, p.z], life: .18, c0: [1, .7, .3], c1: [1, .3, .05], a0: .7, a1: 0, s0: .16, s1: .04 }); this.smkP.emit({ p: [p.x, p.y, p.z], v: [rnd(-.05, .05), rnd(0, .1), rnd(-.05, .05)], life: .7, c0: [.92, .9, .88], c1: [.7, .7, .7], a0: .45, a1: 0, s0: .07, s1: .26 }); }
      if (k < 1) this.flat.put(DISCS + b.slot, { x: p.x, y: .05, z: p.z, s0: .243 * (.6 + 1.2 * k), a0: .1 + .25 * k, ink: [0, 0, 0], tile: ROUND }); else { this.balls.splice(i, 1); this.flat.drop(DISCS + b.slot); this.impact(b); }
    }
    this.balls.forEach((b, i) => put(this.iron, i, b.p, STILL)); shown(this.iron, this.balls.length);
    // splinters
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]; d.t += dt; d.v.y -= 9 * dt; d.p.addScaledVector(d.v, dt); d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      if (d.p.y < 0.03 && d.v.y < 0) { if (!d.wet) { d.wet = 1; for (let k = 0; k < 4; k++) this.smkP.emit({ p: [d.p.x, .05, d.p.z], v: [rnd(-.3, .3), rnd(.6, 1.2), rnd(-.3, .3)], g: 6, life: .4, c0: [1, 1, 1], a0: .8, a1: 0, s0: .05, s1: .1 }); } d.v.set(d.v.x * .2, -0.05, d.v.z * .2); d.w.multiplyScalar(0.9); }
      if (d.t > 3.2) this.debris.splice(i, 1);
    }
    this.debris.forEach((d, i) => put(this.chips, i, d.p, d.r)); shown(this.chips, this.debris.length);
    // fires and smoke that stay
    for (const [c, f] of this.fires) {
      f.acc += dt; const rate = f.smoke ? 0.16 : 0.03;
      while (f.acc > rate) { f.acc -= rate; const [x, z] = cellXZ(c);
        if (!f.smoke) { this.addP.emit({ p: [x + rnd(-.13, .13), f.y + rnd(0, .05), z + rnd(-.13, .13)], v: [rnd(-.08, .08) + .05, rnd(.5, 1), rnd(-.08, .08)], life: rnd(.4, .7), c0: FIRE[(Math.random() * 3) | 0], c1: [.6, .08, .02], a0: .95, a1: 0, s0: rnd(.3, .46), s1: .05 });
          if (Math.random() < .35) this.smkP.emit({ p: [x, f.y + .35, z], v: [rnd(.1, .3), rnd(.4, .7), rnd(-.15, .05)], life: rnd(1.4, 2.2), c0: [.16, .15, .14], c1: [.4, .4, .4], a0: .5, a1: 0, s0: .25, s1: .8, drag: .3 });
          if (Math.random() < .1) this.addP.emit({ p: [x, f.y + .2, z], v: [rnd(-.3, .3), rnd(1, 1.8), rnd(-.3, .3)], g: .8, life: .8, c0: [1, .7, .3], a0: 1, a1: 0, s0: .04, s1: .02 });
        } else this.smkP.emit({ p: [x + rnd(-.1, .1), .1, z + rnd(-.1, .1)], v: [rnd(.05, .2), rnd(.25, .5), rnd(-.1, .05)], life: rnd(1.6, 2.6), c0: [.3, .29, .28], c1: [.55, .55, .55], a0: .35, a1: 0, s0: .2, s1: .7, drag: .2 });
      }
    }
    let nc = 0, nb = 0; for (const [c, f] of this.floats) { f.p.y = .02 + .02 * Math.sin(t * 2 + c); put(f.cask ? this.casks : this.boxes, f.cask ? nc++ : nb++, f.p, f.r); } shown(this.casks, nc); shown(this.boxes, nb);
    // ships bob
    const rock = ({ userData: u }) => { if (u.sunk) return; const b = u.bob, ph = u.ph; b.position.y = 0.012 * amp * Math.sin(t * 1.5 + ph); b.rotation.x = 0.04 * amp * Math.sin(t * 1.1 + ph) / Math.sqrt(u.L); b.rotation.z = 0.018 * amp * Math.sin(t * 0.8 + ph * 1.7) / u.L; };
    for (const o of this.ships.values()) rock(o); if (this.ghost) rock(this.ghost);
    if (this.flags) for (const F of [this.flags.near, this.flags.far]) {
      F.kick *= Math.pow(.05, dt);
      F.bob.position.y = .03 * amp * Math.sin(t * 1.2 + F.ph); F.bob.rotation.x = .022 * amp * Math.sin(t * .9 + F.ph) - .11 * F.kick; F.bob.rotation.z = .012 * amp * Math.sin(t * .7 + F.ph);
    }
    for (let i = this.survivors.length - 1; i >= 0; i--) { const s = this.survivors[i]; s.g.position.addScaledVector(s.dir, dt * .42); if ((s.t += dt) > 16) { this.root.remove(s.g); this.survivors.splice(i, 1); } }
    this.rise(dt); this.addP.update(t); this.smkP.update(t);
    if (!this.visible) return; this.camera(dt);
    if (this.labels.length) { this.cam.updateMatrixWorld(); for (const l of this.labels) this.pin(l); }
  }
}
const STILL = new THREE.Euler();
/* boards come back when a captain looks from one rival's sea to another's: the last few stay ready */
const LANDS = new Map();
function landFor(sig, isl, kit) {
  if (kit === LITE) sig += ' lite'; let g = LANDS.get(sig); if (g) return g;
  const parts = isl.map(c => kit['isle' + ((c * 7 + 3) % 4)]), sum = f => parts.reduce((n, p) => n + f(p), 0), nv = sum(p => p.attributes.position.count), out = {}, idx = new (nv > 65535 ? Uint32Array : Uint16Array)(sum(p => p.index.count)); let v = 0, f = 0;
  g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(parts[0].attributes)) g.setAttribute(k, new THREE.BufferAttribute(out[k] = new a.array.constructor(nv * a.itemSize), a.itemSize, a.normalized));
  isl.forEach((c, i) => {
    const A = parts[i].attributes, n = A.position.count, I = parts[i].index.array, a = ((c * 37) % 8) * Math.PI / 4, cs = Math.cos(a), sn = Math.sin(a), [x, z] = cellXZ(c);
    const turn = (from, to, k, dx, dz) => { for (let i = 0, j = v * k; i < n * k; i += k, j += k) { const u = from[i], w = from[i + 2]; to[j] = cs * u + sn * w + dx; to[j + 1] = from[i + 1]; to[j + 2] = cs * w - sn * u + dz; } };
    turn(A.position.array, out.position, 3, x, z); turn(A.normal.array, out.normal, 4, 0, 0); for (const k of ['aPaint', 'aKind', 'aUv']) out[k].set(A[k].array, v * A[k].itemSize);
    for (let i = 0; i < I.length; i++) idx[f++] = I[i] + v; v += n;
  });
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); LANDS.set(sig, g); if (LANDS.size > 12) { const old = LANDS.keys().next().value; LANDS.get(old).dispose(); LANDS.delete(old); } return g;
}
let PUFFS = null;
function textures() {
  if (PUFFS) return PUFFS; const glow = (g, x, y, r, stops) => { const q = g.createRadialGradient(x, y, 0, x, y, r); for (const [k, a] of stops) q.addColorStop(k, `rgba(255,255,255,${a})`); g.fillStyle = q; g.fillRect(0, 0, 128, 128); };
  const tex = (n, draw) => { const t = new THREE.CanvasTexture(drawTile(n, n, draw)); t.anisotropy = 4; return t; };
  return PUFFS = { soft: tex(64, g => glow(g, 32, 32, 32, [[0, 1], [.4, .55], [1, 0]])), puff: tex(128, g => { for (let i = 0; i < 26; i++) glow(g, 64 + rnd(-26, 26), 64 + rnd(-26, 26), rnd(14, 30), [[0, .35], [1, 0]]); }) };
}

/* ---------------------------------------------------------------- keeping time
   One clock moves every view, 60 times a second (faster screens draw every other turn). The sea is drawn each time; its mirror, the shadows and the small map take turns.
   A phone that can't keep up gets a softer picture, one level at a time. If a softer picture doesn't help, something else holds the screen back (battery saver), and it stays sharp.
   Add ?fps to the address to see the numbers, and ?q=0 to ?q=4 to choose the level. */
const LEVELS = [{ dpr: 2, px: 3.2e6, mirror: .7, soft: 4, shade: 2048 }, { dpr: 1.7, px: 2.2e6, mirror: .6, soft: 4, shade: 2048 }, { dpr: 1.4, px: 1.5e6, mirror: .5, soft: 4, shade: 1024 }, { dpr: 1.1, px: 1e6, mirror: .4, soft: 0, shade: 1024 }, { dpr: .85, px: 6e5, mirror: 0, soft: 0, shade: 1024 }];
const ASKED = new URLSearchParams(location.search), KEPT = 'cc:q', valid = q => q >= 0 && q < LEVELS.length ? q | 0 : null;
/* what was learnt last time: the level that ran smoothly and, for a day, the one that did not */
const recall = () => { try { const [q, best, at] = JSON.parse(localStorage.getItem(KEPT)); if (valid(q) == null) return; PACE.level = q; PACE.known = true; if (Date.now() - at < 864e5) PACE.best = best; } catch (e) { /* first visit, or private browsing */ } };
const PACE = { level: 0, pinned: ASKED.has('q'), known: false, held: false, last: 0, n: 0, skip: 30, count: 0, sum: 0, late: 0, calm: 0, best: 0, usual: 1 / 60, tried: null, log: [] };
if (PACE.pinned) PACE.level = valid(+ASKED.get('q')) || 0; else recall();
function setLevel(q) {
  PACE.level = clamp(q, 0, LEVELS.length - 1); PACE.skip = 12; PACE.count = PACE.sum = PACE.late = PACE.calm = 0; for (const s of STAGES) if (s.view) s.size();
  if (!PACE.pinned) try { localStorage.setItem(KEPT, JSON.stringify([PACE.level, PACE.best, Date.now()])); } catch (e) { /* private browsing */ }
}
/* the first time on a device, behind the harbor: how long does a full picture take, from soft to sharp? A slow phone starts soft instead of stumbling through its first battle */
async function calibrate(s) {
  if (PACE.known || PACE.pinned || s.view || document.hidden) return;
  const gl = s.renderer.getContext(), px = new Uint8Array(4), cam = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, .3, 500), v = { w: innerWidth, h: innerHeight, cam }; let good = LEVELS.length - 1;
  cam.position.set(0, 13, 11); cam.lookAt(0, 0, 0);
  for (let q = good - 1; q >= 0 && !s.view; q--) {
    PACE.level = q; s.size(v); let best = 1e9;
    for (let i = 0; i < 3 && (i < 1 || best < 40); i++) { const t = performance.now(); s.draw(cam, true, i < 1); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); best = Math.min(best, performance.now() - t); }   // reading a dot back makes the page wait for the picture
    if (best > 12) break; good = q; await new Promise(r => setTimeout(r, 30));
  }
  PACE.eager = good > 0; setLevel(good);
}
function judge(dt) {
  PACE.log.push(dt); if (PACE.log.length > 120) PACE.log.shift();
  if (PACE.pinned) return; if (dt > .4) PACE.skip = 25; if (PACE.skip > 0) { PACE.skip--; return; }
  PACE.count++; PACE.sum += dt; if (dt > PACE.usual * 1.24) PACE.late++;
  if (PACE.count < 45 && (PACE.sum < 1 || PACE.count < 12)) return;
  const mean = PACE.sum / PACE.count, late = PACE.late / PACE.count, was = PACE.tried; PACE.count = PACE.sum = PACE.late = 0; PACE.tried = null;
  if (mean < PACE.usual * .7) PACE.usual = 1 / 60;   // the phone runs freely again
  if (late > .2) {
    if (was && mean > was.mean * .9) { if (was.twice || PACE.level === LEVELS.length - 1) { PACE.usual = mean; return setLevel(was.level); } }   // softer, and no faster
    if (PACE.level < LEVELS.length - 1) { PACE.tried = was ? { ...was, twice: true } : { level: PACE.level, mean }; PACE.best = PACE.level + 1; PACE.eager = false; return setLevel(PACE.level + 1); }
  } else if (late > .04) PACE.calm = 0;
  else if (++PACE.calm > (PACE.eager ? 7 : 24) && PACE.level > PACE.best && !STAGES.some(s => s.view && s.view.busy())) setLevel(PACE.level - 1);   // smooth for a good while: try a sharper picture
}
function step(now) {
  const raw = (now - PACE.last) / 1000; if (raw < .0095) return; PACE.last = now; PACE.n++;
  const dt = Math.min(.05, raw), big = STAGES.find(s => !s.small && s.view), map = STAGES.find(s => s.small && s.view);
  for (const s of STAGES) { for (const v of s.views) v.advance(dt); if (s.view) s.scenery(s.view, dt); }
  const wide = map && (!big || map.view.w > big.view.w * .5 || map.view.h > big.view.h * .5);   // the small map, opened over the sea
  if (big && (!wide || PACE.n & 1)) big.turn();
  if (map && (wide || big.n & 1 || map.view.busy())) map.turn();
  if (big || map) judge(raw);
}
function start() {
  if (PACE.on) return; PACE.on = true; PACE.last = performance.now();
  const tick = now => { requestAnimationFrame(tick); if (!PACE.held) step(now); }; requestAnimationFrame(tick);
  setTimeout(async () => {
    try { for (const s of STAGES) await s.rehearse(); for (const s of STAGES) if (!s.small) await calibrate(s); } catch (e) { console.warn('rehearsal', e); }
    PACE.ready = true; if (!STAGES.every(s => s.healthy())) { PACE.held = true; window.dispatchEvent(new Event('sea3d-off')); }   // the page goes back to its flat board
  }, 300);
  if (ASKED.has('fps')) {
    const el = document.body.appendChild(document.createElement('div')); el.style.cssText = 'position:fixed;z-index:99;left:50%;top:calc(env(safe-area-inset-top,0px) + 58px);transform:translateX(-50%);padding:3px 9px;border-radius:8px;background:#000b;color:#7dffb0;font:700 12px/1.5 ui-monospace,monospace;pointer-events:none;white-space:nowrap';
    setInterval(() => { const s = stats(); el.textContent = s.fps ? `${s.fps} fps · max ${s.worst} ms · Q${s.level} · ${s.size}` : PACE.ready ? 'ready' : '…'; }, 500);
  }
}
function stats() {
  const s = STAGES.find(s => s.view), L = s ? PACE.log : [], sum = L.reduce((a, b) => a + b, 0), i = s && s.renderer.info.render;
  return { fps: L.length ? Math.round(L.length / sum) : 0, worst: L.length ? Math.round(Math.max(...L) * 1000) : 0, level: PACE.level, size: s ? s.canvas.width + '×' + s.canvas.height : '', draws: i ? i.calls : 0, triangles: i ? i.triangles : 0 };
}

function supported() { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } }
window.Sea3D = { supported, load, view: (host, o) => new View(host, o), stats, pace: PACE, step, setLevel, version: 3 };
window.dispatchEvent(new Event('sea3d'));
