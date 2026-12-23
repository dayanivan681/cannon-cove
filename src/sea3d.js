/* Cannon Cove 3D sea: three.js board views with water, ships, islands and battle effects. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const KINDS = ['galleon', 'frigate', 'brig', 'schooner', 'sloop'];
const LEN = [5, 4, 3, 3, 2];
const COLS = 'ABCDEFGHIJ';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const cellXZ = c => [(c % 10) - 4.5, ((c / 10) | 0) - 4.5];

/* ---------------------------------------------------------------- shared assets */
let LIB = null, LOADING = null;
const SHIP_U = { uTime: { value: 0 } };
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
// kraken arms: sway and curl in the vertex shader
function writhe(mat) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = SHIP_U.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { float h = max(0., position.y), ph = modelMatrix[3].x * 2.1 + modelMatrix[3].z * 1.7;
        transformed.x += sin(uTime * 3.1 + h * 2.3 + ph) * .11 * h + h * h * (.04 + .07 * sin(uTime * 1.4 + ph));
        transformed.z += cos(uTime * 2.5 + h * 1.8 + ph) * .09 * h; }`);
  };
  mat.customProgramCacheKey = () => 'writhe';
}
function load(base) {
  if (LOADING) return LOADING;
  const gl = new GLTFLoader(), parse = b => new Promise((res, rej) => gl.parse(b, '', res, rej));
  const tiles = Promise.all([seaTile(base, 'relief'), seaTile(base, 'foam')]);
  LOADING = Promise.all([unpack(base, 'models/cove.js', '__coveGLB'), unpack(base, 'models/rowboat.js', '__rowGLB'), unpack(base, 'models/extras.js', '__extrasGLB'), unpack(base, 'models/builds.js', '__buildsBIN')])
    .then(bins => tiles.then(() => bins)).then(bins => { const built = bins.pop(); return Promise.all(bins.map(parse)).then(glbs => [...glbs, built]); }).then(([cove, row, extras, built]) => {
      LIB = {};
      for (const n of ['tentacle', 'head', 'fort']) {
        LIB[n] = extras.scene.getObjectByName(n);
        LIB[n].traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.envMapIntensity = .6; m.castShadow = true; m.receiveShadow = n === 'fort'; } });
      }
      LIB.tentacle.traverse(m => { if (m.isMesh) writhe(m.material); });
      cove.scene.updateMatrixWorld(true);
      const toned = new Set();
      cove.scene.traverse(m => { if (m.isMesh && !toned.has(m.material)) { toned.add(m.material); m.material.color.setRGB(.66, .62, .56); } });
      for (const n of ['isle0', 'isle1', 'isle2', 'isle3', 'barrel', 'crate']) {
        const o = cove.scene.getObjectByName(n); if (!o) continue;
        const wrap = new THREE.Group(); wrap.add(o.clone(true));
        wrap.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.material.envMapIntensity = .5; } });
        LIB[n] = wrap;
      }
      // the whole fleet was designed in 3D Builds: Cuervo Negro, Claude, Sirena, Gaviota and Colibri
      const B = readBuilds(built);
      ['cuervo', 'claude', 'sirena', 'gaviota', 'colibri'].forEach((n, i) => { LIB[KINDS[i]] = buildBuilt(B, n, LEN[i]); });
      row.scene.traverse(m => { if (m.isMesh) { m.material = shipMat(m.material.name); m.castShadow = true; } });
      LIB.rowboat = { scene: row.scene, clips: row.animations };
      return LIB;
    });
  return LOADING;
}
const model = n => LIB && LIB[n] ? LIB[n].clone(true) : new THREE.Group();

/* ---------------------------------------------------------------- the 3D Builds ships (mm, bow +x, z up) */
function readBuilds(buf) {
  const n = new DataView(buf).getUint32(0, true), data = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  data.arr = (T, at, len) => new T(buf.slice(4 + n + at, 4 + n + at + len * T.BYTES_PER_ELEMENT));
  return data;
}
function paint(hex) {
  const name = 'b3d' + hex; if (MAT[name]) return MAT[name];
  const gold = hex === '#e0a93a' || hex === '#f0bc48', glow = hex === '#ffd15e' || hex === '#ffd98a';
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: gold ? .32 : .68, metalness: gold ? .65 : 0, emissive: new THREE.Color(glow ? hex : '#000000'), emissiveIntensity: glow ? 1.6 : 0 });
  m.name = name; return MAT[name] = m;
}
function clothMat(cloth, rose) {
  const black = cloth === '#3b3d46', cream = cloth === '#f0e3c0' || cloth === '#ece3c8';
  if (cream && !rose) return shipMat('canvas');
  const name = black ? 'b3d_blacksail' : rose ? 'b3d_rose' : 'b3d_sail' + cloth; if (MAT[name]) return MAT[name];
  const T = shipTextures(); let m;
  if (black) { m = new THREE.MeshStandardMaterial({ map: T.patched, color: new THREE.Color('#42454f'), side: THREE.DoubleSide, roughness: .86 }); billow(m, false); }
  else {
    const base = shipMat('canvas'); m = base.clone(); m.onBeforeCompile = base.onBeforeCompile; m.customProgramCacheKey = base.customProgramCacheKey;
    if (rose) {
      const map = canvasTex(512, 512, g => {
        g.drawImage(T.canvas.image, 0, 0); g.translate(256, 246); g.scale(512 / 98, 512 / 54); g.fillStyle = '#b8271c'; g.beginPath();
        for (let i = 0; i < 16; i++) { const r = [15, 3.6, 9, 3.6][i % 4], a = Math.PI / 2 + i * Math.PI / 8; g.lineTo(r * Math.cos(a), -r * Math.sin(a)); }
        g.fill();
      });
      map.flipY = false; m.map = m.emissiveMap = map;
    } else { m.color.set(cloth); m.emissive.set(cloth); m.emissiveIntensity = .1; }
  }
  m.name = name; return MAT[name] = m;
}
/* a ship's own flag: a color, maybe an emblem */
function flagMat({ color, emblem, ink }) {
  const name = 'b3d_flag' + color; if (MAT[name]) return MAT[name];
  const map = canvasTex(256, 128, g => {
    g.fillStyle = color; g.fillRect(0, 0, 256, 128); g.fillStyle = ink; g.translate(108, 64); g.beginPath();
    if (emblem === 'star') for (let i = 0; i < 10; i++) { const r = i % 2 ? 19 : 46, a = i * Math.PI / 5; g.lineTo(r * Math.sin(a), -r * Math.cos(a)); }
    if (emblem === 'gull') for (const [x, y] of [[-70, 4], [-34, -30], [0, -4], [34, -30], [70, 4], [34, -10], [0, 22], [-34, -10]]) g.lineTo(x, y);
    g.fill();
  });
  map.flipY = false;
  const m = billow(new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: .8 }), true);
  m.name = name; return MAT[name] = m;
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
  const C = curves.map(c => new THREE.CatmullRomCurve3(c.map(p => new THREE.Vector3(...p))));
  return grid(16, 8, (u, v) => {
    const q = C.map(c => c.getPoint(u)), w = [2 * (v - .5) * (v - 1), -4 * v * (v - 1), 2 * v * (v - .5)];
    return [[0, 1, 2].map(k => q.reduce((sum, p, i) => sum + p.getComponent(k) * w[i], 0)), [u, v]];
  });
}
function buildBuilt(B, name, L) {
  const S = B[name], size = [0, 1, 2].map(i => S.hi[i] - S.lo[i]), mid = (S.lo[0] + S.hi[0]) / 2;
  const sx = (L - 0.06) / size[0], sz = Math.min(sx, 1.2 / size[1]), sy = sx * 0.82;
  const fit = new THREE.Matrix4().set(sx, 0, 0, -mid * sx, 0, 0, sy, -S.wl * sy, 0, -sz, 0, 0, 0, 0, 0, 1);
  const grp = new THREE.Group();
  const add = (g, mat) => { g.applyMatrix4(fit); const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; grp.add(m); };
  for (const m of S.meshes) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(B.arr(Int16Array, m.v, m.nv * 3), v => v / 100), 3));
    g.setIndex(new THREE.BufferAttribute(B.arr(m.w ? Uint32Array : Uint16Array, m.i, m.ni), 1));
    add(toCreasedNormals(g, .6), paint(m.c));
  }
  for (const s of S.sails) add(sailGeometry(s.curves), clothMat(s.c || S.cloth, s.rose));
  const { x, z, notch, point, color } = S.flag, cut = v => point ? Math.abs(2 * v - 1) * (x[1] - x[0]) : notch * (1 - Math.abs(2 * v - 1));
  add(grid(14, 8, (u, v) => [[x[0] + u * (x[1] - x[0] - cut(v)), 0, z[0] + v * (z[1] - z[0])], [u, 1 - v]]), color ? flagMat(S.flag) : shipMat('jolly_roger'));
  grp.userData.muzzles = S.muzzles.map(p => new THREE.Vector3(...p).applyMatrix4(fit));
  return grp;
}

let SHIPTEX = null;
function shipTextures() {
  if (SHIPTEX) return SHIPTEX;
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tex = (w, h, draw) => { const t = canvasTex(w, h, draw); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 8; return t; };
  const planks = tex(512, 512, (g, W, H) => {
    for (let r = 0; r < 8; r++) {
      const y = r * 64, v = 190 + R() * 60; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, W, 64);
      for (let k = 0; k < 60; k++) { g.strokeStyle = `rgba(60,40,20,${.06 + R() * .16})`; g.lineWidth = .6 + R() * 1.8; const x = R() * W, yy = y + 4 + R() * 56; g.beginPath(); g.moveTo(x, yy); g.bezierCurveTo(x + 40, yy + R() * 6 - 3, x + 80, yy + R() * 6 - 3, x + 60 + R() * 120, yy); g.stroke(); }
      g.fillStyle = 'rgba(20,10,4,.72)'; g.fillRect(0, y, W, 4); const sx = R() * W; g.fillRect(sx, y, 4, 64);
      for (const dx of [-12, 14]) for (const dy of [16, 46]) { g.beginPath(); g.arc(sx + dx, y + dy, 3.2, 0, 6.3); g.fill(); }
    }
  });
  const cloth = (patches, emblem) => tex(512, 512, (g, W, H) => {
    g.fillStyle = '#efe3c6'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < .5 ? '255,250,230' : '150,120,80'},${.03 + R() * .05})`; const s = 4 + R() * 34; g.fillRect(R() * W, R() * H, s, s * .5); }
    g.strokeStyle = 'rgba(120,95,60,.42)'; g.lineWidth = 2.5;
    for (let x = 56; x < W; x += 80) { g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 7, H * .33, x - 7, H * .66, x, H); g.stroke(); }
    g.lineWidth = 3; g.beginPath(); g.moveTo(0, 150); g.quadraticCurveTo(W / 2, 172, W, 150); g.stroke();
    for (let x = 30; x < W; x += 44) { g.fillStyle = 'rgba(90,65,35,.75)'; g.fillRect(x, 156 + 10 * Math.sin(x / W * 3.14), 5, 20); }
    g.strokeStyle = 'rgba(130,100,60,.8)'; g.lineWidth = 12; g.strokeRect(6, 6, W - 12, H - 12);
    for (let i = 0; i < patches; i++) { const x = 40 + R() * 380, y = 60 + R() * 370, w = 40 + R() * 66, h = 36 + R() * 56; g.fillStyle = `rgba(150,112,70,${.28 + R() * .24})`; g.fillRect(x, y, w, h); g.setLineDash([7, 6]); g.lineWidth = 2; g.strokeStyle = 'rgba(70,45,25,.8)'; g.strokeRect(x + 4, y + 4, w - 8, h - 8); g.setLineDash([]); }
    if (emblem) {
      g.save(); g.translate(256, 290); g.strokeStyle = g.fillStyle = '#9c2a1c'; g.lineWidth = 16; g.beginPath(); g.arc(0, 0, 96, 0, 6.3); g.stroke();
      for (let i = 0; i < 8; i++) { g.save(); g.rotate(i * Math.PI / 4); const len = i % 2 ? 112 : 176; g.beginPath(); g.moveTo(0, -len); g.lineTo(18, -30); g.lineTo(-18, -30); g.closePath(); g.fill(); g.restore(); }
      g.beginPath(); g.arc(0, 0, 32, 0, 6.3); g.fill(); g.restore();
    }
  });
  const roger = tex(384, 256, (g, W, H) => {
    g.fillStyle = '#121114'; g.fillRect(0, 0, W, H); g.fillStyle = g.strokeStyle = '#f2ead8'; g.lineCap = 'round'; g.lineWidth = 20;
    for (const [a, b, c, d] of [[96, 120, 288, 220], [288, 120, 96, 220]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); for (const [x, y] of [[a, b], [c, d]]) { g.beginPath(); g.arc(x, y, 16, 0, 6.3); g.fill(); } }
    g.beginPath(); g.ellipse(192, 96, 66, 60, 0, 0, 6.3); g.fill(); g.fillRect(160, 130, 64, 42);
    g.fillStyle = '#121114'; for (const x of [166, 218]) { g.beginPath(); g.ellipse(x, 98, 17, 20, 0, 0, 6.3); g.fill(); } g.beginPath(); g.moveTo(192, 118); g.lineTo(182, 138); g.lineTo(202, 138); g.fill();
    for (let x = 172; x <= 212; x += 13) g.fillRect(x, 154, 3, 18);
  });
  const blank = tex(8, 8, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 8, 8); });
  return SHIPTEX = { planks, canvas: cloth(0), patched: cloth(7), emblem: cloth(2, true), roger, blank };
}

function billow(m, flag) {
  m.onBeforeCompile = s => {
    s.uniforms.uTime = SHIP_U.uTime;
    s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', flag
      ? `#include <begin_vertex>
        vec3 wp = (modelMatrix*vec4(position,1.)).xyz; float ph = uTime*7. - uv.x*9. + wp.x + wp.z;
        transformed += normal*sin(ph)*.075*uv.x; transformed.y += cos(ph*.8)*.03*uv.x;`
      : `#include <begin_vertex>
        vec3 wp = (modelMatrix*vec4(position,1.)).xyz; float k = sin(3.14159*uv.x)*sin(3.14159*clamp(uv.y*.84+.02,0.,1.));
        transformed += normal*(sin(uTime*2.6+uv.x*6.+uv.y*4.+wp.x)*.016 + sin(uTime*.9+wp.z*.7)*.028)*k;`);
  };
  m.customProgramCacheKey = () => flag ? 'flag' : 'sail';
  return m;
}
const MAT = {}, CHAR = {};
const WOODS = { oak: [.3, .15, .058], dark_oak: [.14, .065, .026], deck: [.62, .38, .18], mast: [.26, .12, .042], tar: [.035, .04, .035], red_paint: [.5, .035, .022], blue_paint: [.022, .16, .38], white_paint: [.85, .8, .66], teal_paint: [.018, .27, .25], yellow_paint: [.9, .52, .06] };
const PLAIN = { black: [.014, .013, .012], rope: [.085, .055, .03], skin: [.55, .27, .16], skin2: [.25, .115, .055], beard: [.032, .015, .007], hat: [.018, .014, .012], cloth_red: [.55, .028, .018], cloth_navy: [.022, .05, .18], cloth_cream: [.78, .7, .52], cloth_brown: [.12, .06, .028] };
function shipMat(raw) {
  const name = String(raw || '').replace(/[._]\d+$/, '');
  if (MAT[name]) return MAT[name];
  const T = shipTextures();
  const std = (rgb, o) => { const m = new THREE.MeshStandardMaterial(Object.assign({ roughness: .62 }, o)); if (rgb) m.color.setRGB(rgb[0], rgb[1], rgb[2]); m.name = name; return m; };
  let m;
  if (WOODS[name]) m = std(WOODS[name], { map: T.planks, roughness: name === 'tar' ? .34 : .55 });
  else if (PLAIN[name]) m = std(PLAIN[name], { roughness: .8 });
  else if (name === 'gold') m = std([.95, .66, .2], { metalness: 1, roughness: .28 });
  else if (name === 'iron') m = std([.06, .06, .066], { metalness: .8, roughness: .42 });
  else if (name === 'glass_glow') m = std([1, .6, .2], { emissive: new THREE.Color(1, .5, .14), emissiveIntensity: 3.2 });
  else if (/^(canvas|jolly_roger|pennant)/.test(name)) {
    const map = name === 'canvas_emblem' ? T.emblem : name === 'canvas_patched' ? T.patched : name === 'jolly_roger' ? T.roger : name === 'pennant' ? T.blank : T.canvas;
    const sail = name.startsWith('canvas');
    // a little self-light reads as sun coming through the cloth
    m = std(name === 'pennant' ? [.65, .025, .012] : null, { map, side: THREE.DoubleSide, roughness: .86, emissive: new THREE.Color(sail ? 0xffd9b0 : 0x000000), emissiveMap: sail ? map : null, emissiveIntensity: sail ? .13 : 0 });
    billow(m, !sail);
  } else m = std([.4, .3, .2]);
  return MAT[name] = m;
}
function charred(m) {
  if (CHAR[m.name]) return CHAR[m.name];
  const c = m.clone(); c.color.multiplyScalar(.22); c.emissive = new THREE.Color(0); c.emissiveMap = null; c.metalness *= .4;
  c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
  return CHAR[m.name] = c;
}

function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/* the sea tile, sculpted in 3D Builds and baked to pictures: slopes and height of the waves, and the curls of foam */
const TILE = {};
const seaTile = (base, name) => new Promise(ok => new THREE.TextureLoader().load(base + 'art/sea-' + name + '.webp', t => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; TILE[name] = t; ok();
}, undefined, () => { TILE[name] = new THREE.DataTexture(new Uint8Array(name === 'foam' ? [0, 0, 0, 255] : [128, 128, 128, 255]), 1, 1); TILE[name].needsUpdate = true; ok(); }));
const UP = new THREE.Vector3(0, 1, 0);

let TEX = null;
function textures() {
  if (TEX) return TEX;
  const soft = canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); }, false);
  const puff = canvasTex(128, 128, (g) => {
    for (let i = 0; i < 26; i++) { const x = 64 + rnd(-26, 26), y = 64 + rnd(-26, 26), r = rnd(14, 30); const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(255,255,255,.35)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }
  }, false);
  const foam = canvasTex(256, 256, (g) => {
    g.translate(128, 128);
    for (let i = 0; i < 260; i++) { const a = rnd(0, 6.283), r = rnd(70, 118) + Math.sin(a * 5) * 6; const s = rnd(3, 9); g.fillStyle = `rgba(255,255,255,${rnd(0.25, 0.8)})`; g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, s, 0, 6.283); g.fill(); }
    for (let i = 0; i < 60; i++) { const a = rnd(0, 6.283), r = rnd(10, 60); g.fillStyle = `rgba(255,255,255,${rnd(0.1, 0.35)})`; g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, rnd(2, 6), 0, 6.283); g.fill(); }
  }, false);
  const ring = canvasTex(128, 128, (g) => { g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 52, 0, 6.283); g.stroke(); g.lineWidth = 3; g.globalAlpha = .5; g.beginPath(); g.arc(64, 64, 40, 0, 6.283); g.stroke(); }, false);
  const reticle = canvasTex(256, 256, (g) => {
    g.translate(128, 128); g.strokeStyle = '#fff'; g.lineCap = 'round';
    g.lineWidth = 12; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(0, 0, 96, k * Math.PI / 2 + 0.25, k * Math.PI / 2 + 1.3); g.stroke(); }
    g.lineWidth = 8; for (let k = 0; k < 4; k++) { g.save(); g.rotate(k * Math.PI / 2); g.beginPath(); g.moveTo(0, -120); g.lineTo(0, -70); g.stroke(); g.restore(); }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 9, 0, 6.283); g.fill();
  }, false);
  const wood = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#7a4a28'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(${rnd(40, 80) | 0},${rnd(20, 40) | 0},10,${rnd(0.15, 0.4)})`; g.lineWidth = rnd(1, 3); const y = rnd(0, h); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * .3, y + rnd(-4, 4), w * .6, y + rnd(-4, 4), w, y + rnd(-3, 3)); g.stroke(); }
    g.fillStyle = 'rgba(0,0,0,.35)'; for (let x = 0; x < w; x += 128) g.fillRect(x + rnd(-10, 10), 0, 3, h);
  });
  wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
  TEX = { soft, puff, foam, ring, reticle, wood };
  return TEX;
}

/* ---------------------------------------------------------------- water */
/* ---------------------------------------------------------------- sky and water */
const SKY_GLSL = `
uniform float uTime, uNight; uniform vec3 uSunDir;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.13+vec2(7.1,3.7); a*=.5; } return s; }
vec3 skyBase(vec3 d){
  float y=max(d.y,0.);
  vec3 hor=mix(vec3(.70,.80,.86), vec3(.07,.11,.24), uNight);
  vec3 mid=mix(vec3(.38,.60,.84), vec3(.028,.055,.15), uNight);
  vec3 top=mix(vec3(.12,.32,.68), vec3(.004,.009,.04), uNight);
  return mix(mix(hor,mid,smoothstep(0.,.14,y)),top,smoothstep(.1,.6,y));
}
vec3 skyColor(vec3 d){
  float y=max(d.y,0.); vec3 c=skyBase(d);
  float s=max(dot(d,uSunDir),0.);
  c+=mix(vec3(1.,.92,.74), vec3(.45,.55,.85), uNight)*(pow(s,900.)*7.+pow(s,40.)*.3+pow(s,5.)*.08);
  float cl=smoothstep(.5,.86,fbm(d.xz/(y+.14)*1.5+vec2(uTime*.006,0.)))*smoothstep(.015,.14,y);
  c=mix(c, mix(vec3(1.05,1.06,1.08), vec3(.09,.11,.23), uNight), cl*.8);
  c+=uNight*step(.9972,h21(floor(d.xz/(y+.35)*160.)))*smoothstep(.06,.3,y)*.8;
  return c;
}`;
const SKY_VS = `varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }`;
const SKY_FS = SKY_GLSL + `varying vec3 vDir; void main(){ vec3 d=normalize(vDir), col=skyColor(d); float az=atan(d.x,d.z);
  float ridge=(.012+.040*fbm(vec2(az*7.,3.))+.010*fbm(vec2(az*31.,9.)))*smoothstep(.34,.58,vn(vec2(az*3.1,.5)));
  vec3 hill=mix(vec3(.10,.17,.07), vec3(.30,.42,.46), .28+.25*vn(vec2(az*19.,d.y*90.)));
  col=mix(col, mix(hill, vec3(.012,.022,.05), uNight), smoothstep(ridge+.0015,ridge-.0015,d.y)*step(.004,ridge));
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const WATER_VS = `
uniform float uTime; uniform sampler2D uWaves; varying vec3 vPos;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vec2 p=w.xz; float far=smoothstep(6.,16.,length(p));
  w.y+=(texture2D(uWaves,p*.085+vec2(uTime*.012,uTime*.007)).z-.5)*mix(.05,.2,far)+sin(p.x*.4+uTime*.9+p.y*.2)*mix(.012,.12,far);
  vPos=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const WATER_FS = SKY_GLSL + `
uniform sampler2D uDist, uMask, uWaves, uFoam, uRefl; uniform mat4 uMirror; uniform float uRefOn; varying vec3 vPos;
void main(){
  vec2 p=vPos.xz; float t=uTime;
  vec3 V=normalize(cameraPosition-vPos);
  float range=length(cameraPosition-vPos);
  // the sculpted waves laid down three times: each at its own size and heading, each drifting its own way
  vec3 a=texture2D(uWaves, p*.085+vec2(t*.012,t*.007)).xyz*2.-1.;
  vec3 b=texture2D(uWaves, vec2(p.y*.42,-p.x*.2)+vec2(-t*.03,t*.014)).xyz*2.-1.;
  vec3 c=texture2D(uWaves, vec2(p.x*.8-p.y*.6,p.x*.6+p.y*.8)*.034+vec2(-t*.004,t*.006)).xyz*2.-1.;
  vec2 broad=a.xy*.6+vec2(c.x*.8+c.y*.6,c.y*.8-c.x*.6)*.5, fine=vec2(-b.y*.5,b.x), slope=broad*.75+fine*.6;
  float h=(a.z+b.z*.5+c.z)/2.5, rough=mix(.17,.06,smoothstep(18.,80.,range));
  vec3 N=normalize(vec3(-slope.x*rough, 1., -slope.y*rough));
  vec3 R=reflect(-V,N); R.y=abs(R.y);
  float fr=.03+.97*pow(1.-max(dot(N,V),0.),4.);
  vec2 cell=p+5.; vec2 uv=clamp(cell/10.,0.,1.);
  float inb=step(0.,cell.x)*step(cell.x,10.)*step(0.,cell.y)*step(cell.y,10.);
  float d=mix(3., texture2D(uDist,uv).r*3., inb);
  float lag=smoothstep(.95,.25,d);
  vec3 col=mix(mix(vec3(.033,.088,.153),vec3(.001,.01,.028),uNight), mix(vec3(.060,.138,.215),vec3(.004,.045,.07),uNight), smoothstep(-.6,.6,h));
  col*=1.+clamp(dot(slope,-uSunDir.xz),-1.,1.)*.3;   // the side of each wave that faces the sun is lighter
  col=mix(col, mix(vec3(.03,.36,.38),vec3(.01,.12,.14),uNight), lag*.8);
  // the sky lies on the water, with big soft clouds sliding through the ripples
  vec3 sky=skyBase(R)*mix(vec3(.74,.80,.88),vec3(1.),uNight);
  vec2 q=(p+N.xz*11.)*vec2(.085,.15)+vec2(t*.014,0.);
  float cloud=smoothstep(.48,.84,vn(q)*.64+vn(q*2.13+vec2(7.1,3.7))*.36);
  sky=mix(sky, mix(vec3(.44,.55,.69),vec3(.07,.1,.2),uNight), cloud*.6);
  col=mix(col, sky, clamp(fr*.8+.07+cloud*.26,0.,.8));
  // ships, islands and the fort, mirrored: the broad waves bend the picture, as glass would
  vec4 mp=uMirror*vec4(vPos,1.);
  vec4 ref=texture2D(uRefl, mp.xy/mp.w+(broad+fine*.45)*vec2(.5,.62)/range);
  float kr=clamp(fr+mix(.62,.3,smoothstep(.55,.9,V.y)),0.,.84)*uRefOn;
  col=col*(1.-ref.a*kr)+ref.rgb*mix(vec3(.64,.72,.76),vec3(.9),uNight)*kr;
  float s=max(dot(R,uSunDir),0.);
  col+=mix(vec3(1.,.96,.9),vec3(.5,.62,.9),uNight)*(pow(s,900.)*mix(.35,2.4,uNight)+pow(s,60.)*mix(.006,.1,uNight));
  float foam=0.;
  if(d<.42) foam=smoothstep(.42,.3,d)*smoothstep(.1,.2,d)*smoothstep(.35,.65,vn(p*7.+vec2(t*.6,-t*.4))*.6+vn(p*15.-t*.5)*.4);   // surf round the islands
  // sculpted curls of foam, which come and go as the swell passes under them
  vec2 ride=slope*.012;
  float curls=texture2D(uFoam, p*.25+vec2(t*.009,-t*.005)+ride).r*smoothstep(.05,.6,c.z+a.z*.3)
    +texture2D(uFoam, vec2(-p.y,p.x)*.4+vec2(-t*.013,t*.008)+ride).r*smoothstep(.1,.65,a.z*.3-c.z)*.7;
  foam+=curls*sqrt(curls)*smoothstep(-.6,.5,b.z)*mix(.8,.35,smoothstep(13.,30.,range))*(1.-inb*.35);
  col=mix(col, mix(vec3(.9,.93,.95),vec3(.3,.4,.55),uNight), clamp(foam,0.,.85));
  vec2 g=abs(fract(cell)-.5); float m=max(g.x,g.y);
  float lw=fwidth(cell.x)*1.3;
  col=mix(col, vec3(.55,.9,.95), (1.-smoothstep(0.,lw,.5-m))*inb*.22);
  float rim=max(abs(p.x),abs(p.y));
  col=mix(col, vec3(1.,.72,.3), (1.-smoothstep(.02,.02+lw,abs(rim-5.02)))*.75);
  vec4 k=texture2D(uMask,(floor(cell)+.5)/10.)*inb;
  float inner=1.-smoothstep(.4,.5,m), edge=smoothstep(.37,.45,m)*(1.-smoothstep(.47,.5,m)), pulse=.75+.25*sin(t*5.);
  col=mix(col,vec3(1.),k.g*(.2*inner+.7*edge)*pulse);
  col=mix(col,vec3(1.,.22,.14),k.r*(.1*inner+.5*edge));
  col=mix(col,vec3(1.,.66,.14),k.b*(.34*inner+.75*edge)*(.8+.2*sin(t*3.)));
  float fog=smoothstep(30.,90.,range);
  vec3 far=normalize(vec3(-V.x,.012,-V.z)); s=max(dot(far,uSunDir),0.);
  col=mix(col, mix(vec3(.30,.52,.76), skyBase(far)+vec3(.45,.55,.85)*(pow(s,40.)*.3+pow(s,5.)*.08), uNight), fog);
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const P_VS = `attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vC;
void main(){ vC=aColor; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=aSize*uScale/max(.001,-mv.z); gl_Position=projectionMatrix*mv; }`;
const P_FS = `uniform sampler2D uTex; varying vec4 vC;
void main(){ vec4 t=texture2D(uTex,gl_PointCoord); gl_FragColor=vec4(vC.rgb,vC.a*t.a); if(gl_FragColor.a<.004) discard;
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
class Particles {
  constructor(n, tex, additive) {
    this.n = n; this.i = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.c0 = new Float32Array(n * 3); this.c1 = new Float32Array(n * 3); this.a = new Float32Array(n * 2); this.s = new Float32Array(n * 2);
    this.grav = new Float32Array(n); this.drag = new Float32Array(n); this.alive = 0;
    this.mat = new THREE.ShaderMaterial({ uniforms: { uTex: { value: tex }, uScale: { value: 500 } }, vertexShader: P_VS, fragmentShader: P_FS, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.obj = new THREE.Points(g, this.mat); this.obj.frustumCulled = false; this.obj.renderOrder = additive ? 6 : 5;
    this.g = g;
  }
  emit(o) {
    const k = this.i; this.i = (this.i + 1) % this.n;
    this.pos.set(o.p, k * 3); this.v.set(o.v || [0, 0, 0], k * 3);
    this.life[k] = 0; this.max[k] = o.life || 1;
    this.c0.set(o.c0 || [1, 1, 1], k * 3); this.c1.set(o.c1 || o.c0 || [1, 1, 1], k * 3);
    this.a[k * 2] = o.a0 ?? 1; this.a[k * 2 + 1] = o.a1 ?? 0;
    this.s[k * 2] = o.s0 ?? 0.2; this.s[k * 2 + 1] = o.s1 ?? o.s0 ?? 0.2;
    this.grav[k] = o.g ?? 0; this.drag[k] = o.drag ?? 0;
  }
  update(dt) {
    const { n, pos, v, life, max, col, size } = this;
    for (let k = 0; k < n; k++) {
      if (life[k] >= max[k]) { size[k] = 0; continue; }
      life[k] += dt; const t = Math.min(1, life[k] / max[k]);
      const j = k * 3; const d = Math.max(0, 1 - this.drag[k] * dt);
      v[j + 1] -= this.grav[k] * dt; v[j] *= d; v[j + 1] *= d; v[j + 2] *= d;
      pos[j] += v[j] * dt; pos[j + 1] += v[j + 1] * dt; pos[j + 2] += v[j + 2] * dt;
      const c = k * 4;
      col[c] = this.c0[j] + (this.c1[j] - this.c0[j]) * t; col[c + 1] = this.c0[j + 1] + (this.c1[j + 1] - this.c0[j + 1]) * t; col[c + 2] = this.c0[j + 2] + (this.c1[j + 2] - this.c0[j + 2]) * t;
      const a0 = this.a[k * 2], a1 = this.a[k * 2 + 1];
      col[c + 3] = (a0 + (a1 - a0) * t) * Math.min(1, life[k] * 12);
      size[k] = this.s[k * 2] + (this.s[k * 2 + 1] - this.s[k * 2]) * t;
      if (life[k] >= max[k]) size[k] = 0;
    }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.aColor.needsUpdate = true; this.g.attributes.aSize.needsUpdate = true;
  }
}

/* ---------------------------------------------------------------- view */
const FIRE = [[1, .85, .4], [1, .45, .08], [.9, .18, .03]];
class View {
  constructor(host, o = {}) {
    this.host = host; this.o = o; this.small = !!o.small; this.war = !!o.war && !this.small;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.sharp = Math.min(devicePixelRatio || 1, this.small ? 1.5 : 2); r.setPixelRatio(this.sharp);
    r.shadowMap.enabled = !this.small; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.domElement.className = 'sea3d-cv';
    host.appendChild(r.domElement);
    this.fx = document.createElement('div'); this.fx.className = 'sea3d-fx'; host.appendChild(this.fx);
    const sc = this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(32, 1, 0.3, 500);
    this.dist = new THREE.DataTexture(new Uint8Array(40 * 40 * 4), 40, 40); this.dist.magFilter = this.dist.minFilter = THREE.LinearFilter;
    this.mask = new THREE.DataTexture(new Uint8Array(100 * 4), 10, 10); this.mask.magFilter = this.mask.minFilter = THREE.NearestFilter;
    // the small "your sea" map goes without reflections
    this.mirror = this.small ? null : new THREE.WebGLRenderTarget(4, 4, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    this.mcam = new THREE.PerspectiveCamera();
    const none = new THREE.DataTexture(new Uint8Array(4), 1, 1); none.needsUpdate = true;
    const wu = this.wu = { uTime: { value: 0 }, uNight: { value: 0 }, uSunDir: { value: new THREE.Vector3(-0.42, 0.4, -0.82).normalize() }, uDist: { value: this.dist }, uMask: { value: this.mask },
      uWaves: { value: TILE.relief }, uFoam: { value: TILE.foam }, uRefl: { value: this.mirror ? this.mirror.texture : none }, uMirror: { value: new THREE.Matrix4() }, uRefOn: { value: this.mirror ? 1 : 0 } };
    const skyMat = () => new THREE.ShaderMaterial({ uniforms: { uTime: wu.uTime, uNight: wu.uNight, uSunDir: wu.uSunDir }, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false });
    const dome = new THREE.SphereGeometry(200, 48, 24);
    this.sky = new THREE.Mesh(dome, skyMat()); sc.add(this.sky);
    this.envScene = new THREE.Scene(); this.envScene.add(new THREE.Mesh(dome, skyMat()));
    this.hemi = new THREE.HemisphereLight(0xdcebff, 0x2a6878, 1); sc.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xfff0da, 2.7);
    sun.position.set(-7, 6.5, 5.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.025; sc.add(sun);
    const rim = this.rim = new THREE.DirectionalLight(0xbfd6ff, 0.8); rim.position.set(-4, 2.5, -9); sc.add(rim);
    this.flash = new THREE.PointLight(0xffa040, 0, 7, 1.4); sc.add(this.flash);
    this.night = 0; this.makeEnv(); sc.environmentIntensity = 0.8;
    const sheet = new THREE.PlaneGeometry(2, 2, 200, 200).rotateX(-Math.PI / 2), at = sheet.attributes.position;   // fine near the board, coarse towards the horizon
    for (let i = 0; i < at.count; i++) for (const k of ['X', 'Z']) { const u = at['get' + k](i); at['set' + k](i, 14 * u + 116 * u ** 5); }
    this.water = new THREE.Mesh(sheet, new THREE.ShaderMaterial({ uniforms: wu, vertexShader: WATER_VS, fragmentShader: WATER_FS }));
    this.water.frustumCulled = false; sc.add(this.water);
    const shp = new THREE.Mesh(new THREE.PlaneGeometry(22, 23).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.14, depthWrite: false }));
    shp.position.y = 0.03; shp.receiveShadow = true; shp.renderOrder = 1; sc.add(shp); this.shadows = shp;
    const T = textures();
    this.buoys();
    if (!this.small) { const f = this.fort = LIB.fort.clone(true); f.scale.setScalar(.92); sc.add(f); }
    this.layer = new THREE.Group(); sc.add(this.layer);
    this.addP = new Particles(this.small ? 900 : 2600, T.soft, true);
    this.smkP = new Particles(this.small ? 900 : 2600, T.puff, false);
    sc.add(this.addP.obj, this.smkP.obj);
    this.reticle = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: T.reticle, transparent: true, depthWrite: false, color: 0xffffff, toneMapped: false }));
    this.reticle.visible = false; this.reticle.renderOrder = 4; sc.add(this.reticle);
    this.balls = []; this.anims = []; this.debris = []; this.fires = new Map(); this.markers = new Map(); this.ships = new Map(); this.isles = new Map(); this.pending = new Map();
    this.survivors = []; this.krakens = []; this.labels = []; this.gulls = []; this.flags = null; this.row = null; this.move = null;
    if (this.war) this.flags = { near: this.flagship('frigate', -7.0, .3, Math.PI / 2 + .14), far: this.flagship('galleon', 7.0, -.6, -Math.PI / 2 - .14) };
    if (!this.small) { this.row = this.rowboat(.64); this.makeGulls(5); }
    this.state = null; this.key = null; this.gen = 0; this.sinking = 0; this.hover = null; this.shake = 0; this.t = 0; this.last = performance.now();
    this.raycaster = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.bindInput();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
    this.io = new IntersectionObserver(es => { this.visible = es[0].isIntersecting; }); this.io.observe(host); this.visible = true;
    this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop);
  }
  makeEnv() {
    const pm = new THREE.PMREMGenerator(this.renderer); if (this.env) this.env.dispose();
    this.env = pm.fromScene(this.envScene, 0.02, 0.1, 500); this.scene.environment = this.env.texture; pm.dispose();
  }
  setNight(n) {
    n = n ? 1 : 0; if (this.night === n) return; this.night = n; this.wu.uNight.value = n;
    this.hemi.color.set(n ? 0x8ea4e0 : 0xdcebff); this.hemi.groundColor.set(n ? 0x14202c : 0x2a6878); this.hemi.intensity = n ? 0.6 : 1;
    this.wu.uSunDir.value.set(-0.42, n ? 0.16 : 0.4, n ? -0.89 : -0.82).normalize();
    this.sun.color.set(n ? 0xb4caff : 0xfff0da); this.sun.intensity = n ? 1.5 : 2.7;
    this.rim.color.set(n ? 0x6a86d8 : 0xbfd6ff); this.rim.intensity = 0.8;
    this.renderer.toneMappingExposure = n ? 1.25 : 1;
    this.makeEnv();
  }
  /* --------- scenery */
  buoys() {
    const g = new THREE.Group(); this.scene.add(g);
    const red = new THREE.MeshStandardMaterial({ color: 0xc23520, roughness: .5 }), white = new THREE.MeshStandardMaterial({ color: 0xf1e6cf, roughness: .6 }), lamp = new THREE.MeshStandardMaterial({ color: 0xffc060, emissive: 0xff9a30, emissiveIntensity: 2.6 });
    const part = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = true; return m; };
    const float = new THREE.CylinderGeometry(.19, .14, .16, 14), band = new THREE.CylinderGeometry(.195, .195, .05, 14), cone = new THREE.ConeGeometry(.13, .3, 14), bulb = new THREE.SphereGeometry(.07, 12, 8);
    this.floats = [[-5.45, -5.45], [5.45, -5.45], [-5.45, 5.45], [5.45, 5.45], [5.45, 0], [0, 5.45]].map(([x, z], i) => {
      const b = new THREE.Group(); b.add(part(float, red, .06), part(band, white, .11), part(cone, red, .28), part(bulb, lamp, .47)); b.position.set(x, 0, z); b.userData.ph = i * 1.7; g.add(b); return b;
    });
    const glyph = txt => canvasTex(64, 64, (c2, W, H) => {
      c2.font = '900 46px Nunito, system-ui, sans-serif'; c2.textAlign = 'center'; c2.textBaseline = 'middle';
      c2.lineWidth = 9; c2.lineJoin = 'round'; c2.strokeStyle = 'rgba(10,30,40,.75)'; c2.strokeText(txt, W / 2, H / 2 + 2); c2.fillStyle = '#fff0cc'; c2.fillText(txt, W / 2, H / 2 + 2);
    });
    const geo = new THREE.PlaneGeometry(0.46, 0.46).rotateX(-Math.PI / 2);
    const lab = (t, x, z) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: glyph(t), transparent: true, depthWrite: false, toneMapped: false })); m.position.set(x, 0.08, z); m.renderOrder = 2; g.add(m); };
    for (let i = 0; i < 10; i++) { lab(COLS[i], i - 4.5, -5.4); lab(String(i + 1), -5.38, i - 4.5); }
  }
  flagship(kind, x, z, ry) {
    const g = new THREE.Group(), bob = new THREE.Group(); bob.add(model(kind)); g.add(bob); g.position.set(x, 0, z); g.rotation.y = ry; g.scale.setScalar(kind === 'galleon' ? 1.05 : 1.14); this.scene.add(g);
    return { g, bob, kind, ph: Math.random() * 6, kick: 0, n: 0 };
  }
  rowboat(s) {
    const g = new THREE.Group(), r = LIB.rowboat.scene.clone(true); r.scale.setScalar(s); g.add(r); this.scene.add(g);
    const mixer = new THREE.AnimationMixer(r); for (const c of LIB.rowboat.clips) mixer.clipAction(c).play();
    return { g, mixer, t: 0 };
  }
  survive(x, z) {
    if (this.small) return;
    const b = this.rowboat(.42); b.g.position.set(x, 0, z + .55);
    b.dir = new THREE.Vector3(x > 0 ? 1 : -1, 0, .45).normalize(); b.g.rotation.y = Math.atan2(-b.dir.z, b.dir.x);
    this.survivors.push(b);
  }
  kraken(x, z, L, d) {
    if (this.small || reduced()) return;
    const g = new THREE.Group(), h = (L - 1) / 2 + .7, arms = [];
    g.position.set(x, 0, z); this.scene.add(g);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * 6.283 + .5, u = Math.cos(a) * h, w = Math.sin(a) * 1.05, px = d ? w : u, pz = d ? u : w;
      const m = LIB.tentacle.clone(true); m.position.set(px, -3, pz); m.rotation.y = Math.atan2(pz, -px); m.scale.setScalar(rnd(.75, 1.05)); g.add(m); arms.push(m);
      if (i % 2) this.after(.15 + i * .1, () => { if (g.parent) this.splash(x + px, z + pz); });
    }
    const head = LIB.head.clone(true); head.rotation.y = -Math.PI / 2; head.position.set(0, -2, d ? -(h + .5) : -1.7); g.add(head);
    this.krakens.push({ g, arms, head, t: 0 });
  }
  rise(dt) {
    const up = (t, from, dur) => ease(Math.max(0, Math.min(1, (t - from) / dur)));
    for (let i = this.krakens.length - 1; i >= 0; i--) {
      const K = this.krakens[i]; K.t += dt;
      K.arms.forEach((m, j) => { m.position.y = -3 + 2.85 * up(K.t, j * .09, 1.1) * (1 - up(K.t, 5 + j * .05, 1.3)); });
      K.head.position.y = -2 + 1.8 * up(K.t, .5, 1.2) * (1 - up(K.t, 4.8, 1.2)) + Math.sin(K.t * 3) * .04;
      if (K.t > 6.8) { this.scene.remove(K.g); this.krakens.splice(i, 1); }
    }
  }
  makeGulls(n) {
    const white = new THREE.MeshStandardMaterial({ color: 0xf6f2ea, roughness: .8, side: THREE.DoubleSide });
    const wing = s => { const w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute([.07, 0, 0, -.07, 0, 0, -.05, 0, s * .34], 3)); w.computeVertexNormals(); return new THREE.Mesh(w, white); };
    const body = new THREE.SphereGeometry(.055, 8, 6).scale(2, .8, .8);
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group(), l = wing(1), r = wing(-1); g.add(new THREE.Mesh(body, white), l, r); this.scene.add(g);
      this.gulls.push({ g, l, r, cx: rnd(-4, 4), cz: rnd(-9, -3), rad: rnd(2.5, 6), y: rnd(2.6, 4.2), sp: rnd(.2, .42) * (i % 2 ? 1 : -1), ph: rnd(0, 6.3) });
    }
  }
  /* the square under a finger or the mouse, or null */
  cell(e) {
    const r = this.renderer.domElement.getBoundingClientRect(), p = new THREE.Vector3();
    this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.cam);
    if (!this.raycaster.ray.intersectPlane(this.plane, p)) return null;
    const x = Math.floor(p.x + 5), z = Math.floor(p.z + 5); return x >= 0 && x < 10 && z >= 0 && z < 10 ? z * 10 + x : null;
  }
  bindInput() {
    const el = this.renderer.domElement; el.style.touchAction = 'none';   // a finger on the sea plays: it never scrolls or zooms the page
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
  resize(quiet) {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    const cap = Math.max(1, Math.sqrt(3.2e6 / (w * h)));   // a full screen of water is a lot of pixels: big sharp screens get a few less
    this.renderer.setPixelRatio(Math.min(this.sharp, cap));
    this.renderer.setSize(w, h, false); this.cam.aspect = w / h;
    if (this.mirror) { const k = Math.min(this.renderer.getPixelRatio() * .7, 1100 / w); this.mirror.setSize(Math.max(4, Math.round(w * k)), Math.max(4, Math.round(h * k))); }
    this.fit(); this.addP.mat.uniforms.uScale.value = this.smkP.mat.uniforms.uScale.value = h * this.renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov) / 2));
    if (this.drawn && this.visible && !quiet) this.draw();   // turned or unfolded: no blank picture until the next frame
  }
  place(look, dist, tilt, yaw) {
    const s = Math.sin(tilt);
    this.cam.position.set(look.x + dist * s * Math.sin(yaw), look.y + dist * Math.cos(tilt), look.z + dist * s * Math.cos(yaw));
    this.cam.lookAt(look);
  }
  /* The board as large as the controls leave room for, in the middle of the screen. The host's CSS padding is the room the controls take. */
  fit() {
    const cam = this.cam, w = this.host.clientWidth || 1, h = this.host.clientHeight || 1, a = w / h, up = a < 1.2;
    const css = getComputedStyle(this.host), [pt, pr, pb, pl] = ['Top', 'Right', 'Bottom', 'Left'].map(k => parseFloat(css['padding' + k]) || 0);
    cam.fov = up && !this.small ? clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(.27) / a)), 32, 60) : 32;   // a screen held upright gets a taller lens: same board, more sea above and below
    cam.clearViewOffset(); cam.updateProjectionMatrix();
    const look = this.look = new THREE.Vector3(0, 0, .15), P = (x, y, z) => new THREE.Vector3(x, y, z);
    const frame = [], all = [];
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
    if (this.fort) { const side = this.war && !up ? 1 : -1; this.fort.position.set(7.3 * side, 0, -6.6); this.fort.rotation.y = -.42 * side; }   // clear of the small map in the corner
    // the two flagships: beside the board, or above and below it on a screen held upright
    if (this.flags) for (const [k, x, z, ry] of up ? [['near', -.1, 6.95, Math.PI + .1], ['far', -.3, -7.4, .1]] : [['near', -6.75, 1.5, Math.PI / 2 + .1], ['far', 6.75, -.5, -Math.PI / 2 - .1]]) { const g = this.flags[k].g; g.position.set(x, 0, z); g.rotation.y = ry; }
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
        look = look.clone().lerp(m.look, k); dist *= 1 - m.zoom * k; tilt += m.tilt * k; yaw += (m.yaw + (m.intro ? u * .35 : 0)) * k;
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
    this.state = s;
    // islands
    const isl = new Set(s.isl || []);
    for (const [c, o] of this.isles) if (!isl.has(c)) { this.layer.remove(o); this.isles.delete(c); }
    for (const c of isl) if (!this.isles.has(c)) {
      const o = model('isle' + ((c * 7 + 3) % 4)); const [x, z] = cellXZ(c); o.position.set(x, 0.0, z); o.rotation.y = ((c * 37) % 8) * Math.PI / 4; this.layer.add(o); this.isles.set(c, o);
    }
    this.paintDist(isl);
    // ships
    const want = new Map();
    for (const sh of s.ships || []) want.set(sh.i, sh);
    for (const [i, o] of this.ships) { const w = want.get(i); if (!w || w.v !== o.userData.v || !!w.sunk !== o.userData.sunk) { if (!(w && w.sunk && !o.userData.sunk && this.pendingSink(i))) { this.layer.remove(o); this.ships.delete(i); } } }
    for (const [i, w] of want) if (!this.ships.has(i)) {
      if (w.sunk && this.pendingSink(i)) continue; // wreck shows when the ball lands
      this.addShip(i, w.v, !!w.sunk, !this.firstPaint && w.sunk);
    }
    // ghost
    if (this.ghost && (!s.ghost || this.ghost.userData.k !== `${s.ghost.i}:${s.ghost.v}:${s.ghost.ok}`)) this.dropGhost();
    if (s.ghost && !this.ghost) this.ghost = this.makeGhost(s.ghost);
    // marks
    const mk = new Map(s.mk || []);
    for (const [c, o] of this.markers) if (!mk.has(c)) { this.layer.remove(o.obj); this.markers.delete(c); this.fires.delete(c); }
    for (const [c, m] of mk) { if (this.pending.has(c)) continue; const cur = this.markers.get(c); if (this.sinking && cur && cur.m === 'h' && m === 's') continue; if (!cur || cur.m !== m) this.setMark(c, m, false); }
    this.paintMask();
    this.firstPaint = false;
  }
  pendingSink(i) { for (const p of this.pending.values()) if (p.sunk && p.sunk.some(s => s.i === i)) return true; return false; }
  clearBoard() {
    for (const o of [...this.isles.values(), ...this.ships.values()]) this.layer.remove(o);
    for (const o of this.markers.values()) this.layer.remove(o.obj);
    for (const b of this.balls) this.scene.remove(b.mesh, b.shadow);
    for (const b of this.survivors) this.scene.remove(b.g); this.survivors = []; for (const K of this.krakens) this.scene.remove(K.g); this.krakens = []; this.isles.clear(); this.ships.clear(); this.markers.clear(); this.fires.clear(); this.pending.clear(); this.balls = []; this.gen++; this.sinking = 0;
    this.dropGhost();
  }
  addShip(i, v, sunk, animate, track = true) {
    const outer = new THREE.Group(), inner = model(KINDS[i]);
    if (sunk) inner.traverse(m => { if (m.isMesh) m.material = charred(m.material); });
    const L = LEN[i], c = v >> 1, d = v & 1, x = c % 10, y = (c / 10) | 0;
    const cx = d ? x : x + (L - 1) / 2, cy = d ? y + (L - 1) / 2 : y;
    outer.position.set(cx - 4.5, 0, cy - 4.5); outer.rotation.y = d ? -Math.PI / 2 : 0;
    const bob = new THREE.Group(); bob.add(inner); outer.add(bob);
    outer.userData = { i, v, sunk, bob, ph: Math.random() * 6.28, L };
    if (sunk) {
      const lay = k => { bob.position.y = -.22 * k; bob.rotation.x = .26 * k; bob.rotation.z = -.1 * k; };
      if (animate) { this.anims.push({ t: 0, dur: 2.8, f: k => lay(ease(k)) }); this.survive(cx - 4.5, cy - 4.5); this.kraken(cx - 4.5, cy - 4.5, L, d); } else lay(1);
    }
    this.layer.add(outer); if (track) this.ships.set(i, outer);
    return outer;
  }
  dropGhost() { if (!this.ghost) return; this.layer.remove(this.ghost); this.ghost.traverse(m => { if (m.isMesh) m.material.dispose(); }); this.ghost = null; }
  makeGhost(gh) {
    const o = this.addShip(gh.i, gh.v, false, false, false);
    o.traverse(m => {
      if (!m.isMesh) return;
      const g = m.material.clone(); g.onBeforeCompile = m.material.onBeforeCompile; g.customProgramCacheKey = m.material.customProgramCacheKey;
      g.transparent = true; g.opacity = gh.ok ? .62 : .46; if (!gh.ok) { g.color.set(0xff5040); g.emissive.set(0x70140a); g.emissiveMap = null; g.emissiveIntensity = 1; }
      m.material = g; m.castShadow = false;
    });
    o.userData.k = `${gh.i}:${gh.v}:${gh.ok}`; o.userData.ghost = true;
    return o;
  }
  setMark(c, m, fresh) {
    const old = this.markers.get(c); if (old) { this.layer.remove(old.obj); this.fires.delete(c); }
    const [x, z] = cellXZ(c), T = textures(), g = new THREE.Group(); g.position.set(x, 0, z);
    if (m === 'm') {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.78).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: T.foam, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
      f.position.y = 0.045; f.rotation.y = Math.random() * 6.28; f.renderOrder = 3; g.add(f); g.userData.spin = f;
    } else {
      const deck = this.shipAt(c);
      g.userData.fire = { y: deck ? 0.2 : 0.06, smoke: m === 's', acc: 0 };
      if (!deck) { const b = model(Math.random() < 0.5 ? 'barrel' : 'crate'); b.position.set(rnd(-0.18, 0.18), 0.02, rnd(-0.18, 0.18)); b.rotation.set(rnd(-0.4, 0.4), rnd(0, 6), rnd(-0.4, 0.4)); g.add(b); g.userData.float = b; }
      const scorch = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: T.soft, color: 0x1a1008, transparent: true, opacity: deck ? 0 : 0.35, depthWrite: false }));
      scorch.position.y = 0.04; g.add(scorch);
      this.fires.set(c, g);
    }
    this.layer.add(g); this.markers.set(c, { m, obj: g });
  }
  shipAt(c) { for (const o of this.ships.values()) { const { i, v, sunk } = o.userData; if (sunk) continue; const L = LEN[i], s = v >> 1, d = v & 1; for (let k = 0; k < L; k++) if (s + (d ? k * 10 : k) === c) return o; } return null; }
  paintDist(isl) {
    const sig = [...isl].sort().join(','); if (sig === this.distSig) return; this.distSig = sig;
    const D = this.dist.image.data, pts = [...isl].map(cellXZ);
    for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) {
      const x = (i + 0.5) / 4 - 5, z = (j + 0.5) / 4 - 5; let best = 9;
      for (const [px, pz] of pts) { const dx = Math.max(0, Math.abs(x - px) - 0.12), dz = Math.max(0, Math.abs(z - pz) - 0.12); best = Math.min(best, Math.hypot(dx, dz)); }
      const k = (j * 40 + i) * 4; D[k] = D[k + 1] = D[k + 2] = clamp(best / 3 * 255, 0, 255); D[k + 3] = 255;
    }
    this.dist.needsUpdate = true;
  }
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
    this.reticle.visible = show;
    if (show) { const [x, z] = cellXZ(c); this.reticle.position.set(x, 0.07, z); }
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
  after(sec, f) { this.anims.push({ t: 0, dur: sec, f: () => {}, done: f }); }
  muzzle(p, dir) {
    this.flash.position.copy(p); this.flash.intensity = 45; this.flashT = .35;
    for (let k = 0; k < 14; k++) { const s = rnd(1.5, 5); this.addP.emit({ p: [p.x, p.y, p.z], v: [dir.x * s + rnd(-.5, .5), rnd(-.3, .6), dir.z * s + rnd(-.5, .5)], drag: 5, life: rnd(.1, .28), c0: [1, .68, .22], c1: [.9, .18, .02], a0: .85, a1: 0, s0: rnd(.35, .85), s1: .18 }); }
    for (let k = 0; k < 22; k++) { const s = rnd(.4, 2.6); this.smkP.emit({ p: [p.x + dir.x * .15, p.y, p.z + dir.z * .15], v: [dir.x * s + rnd(-.25, .25), rnd(-.05, .5), dir.z * s + rnd(-.25, .25)], drag: 2.1, life: rnd(1.1, 2.4), c0: [.45, .41, .37], c1: [.27, .26, .28], a0: .6, a1: 0, s0: rnd(.4, .75), s1: rnd(1.7, 2.7) }); }
  }
  launch(c, sh, last, n) {
    const [tx, tz] = cellXZ(c);
    const far = sh.from === 'far', F = this.flags && this.flags[far ? 'far' : 'near'];
    let from;
    if (F) {
      const guns = LIB[F.kind].userData.muzzles.filter(m => m.z > 0);
      F.g.updateMatrixWorld(true); F.n += 1; from = F.bob.localToWorld(guns[F.n % guns.length].clone());
      if (!n) { const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(F.g.quaternion); [0, 2, 4].forEach((o, j) => { const at = () => { F.kick = 1; this.muzzle(F.bob.localToWorld(guns[(F.n + o) % guns.length].clone()), dir); }; if (j && !reduced()) this.after(j * .11, at); else if (!j) at(); }); }
    } else from = new THREE.Vector3(tx * 0.4 + rnd(-1.2, 1.2), 2.2, far ? -9.5 : 9.5);
    const to = new THREE.Vector3(tx, 0.05, tz);
    const dist = from.distanceTo(to), dur = (0.85 + dist * 0.035) * (reduced() ? 0.7 : 1), peak = 1.3 + dist * 0.11;
    if (!this.ballGeo) { this.ballGeo = new THREE.SphereGeometry(0.11, 18, 12); this.ballMat = new THREE.MeshStandardMaterial({ color: 0x1d1d1f, metalness: 0.7, roughness: 0.35 }); }
    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat); mesh.castShadow = true; mesh.position.copy(from);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.11, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    this.scene.add(mesh, shadow);
    if (!n) {
      this.o.sfx && this.o.sfx(far ? 'boom' : 'cannon', { pan: from.x / 9 });
      const mid = F ? new THREE.Vector3((from.x + tx) * .42, .7, (from.z + tz) * .5) : new THREE.Vector3(tx * .6, .3, tz * .6);
      this.cine({ look: mid, zoom: .24, tilt: .3, yaw: F ? (far ? -.34 : .34) : 0, dur: dur + 1.25 });
    }
    this.o.sfx && this.o.sfx('whistle', { delay: dur * 0.3, dur: dur * 0.7, far });
    this.balls.push({ mesh, shadow, from, to, dur, peak, t: 0, c, sh, last, trail: 0 });
  }
  impact(b) {
    const { c, sh } = b; this.scene.remove(b.mesh, b.shadow); b.shadow.geometry.dispose(); b.shadow.material.dispose();
    const res = (sh.res && sh.res[c]) || 'm';
    const [x, z] = cellXZ(c);
    this.pending.delete(c);
    if (res === 'm') this.splash(x, z); else this.explode(x, z, 1);
    const st = this.state; const m = st && new Map(st.mk || []).get(c);
    if (m) this.setMark(c, m, true);
    if (sh.cells.length === 1) this.label(c, res === 'm' ? 'Splash' : 'Hit!', res === 'm' ? 'miss' : 'hit');
    else if (b.last) { const hits = sh.cells.filter(q => (sh.res || {})[q] === 'h').length; this.label(sh.cells[(sh.cells.length / 2) | 0], hits ? (hits > 1 ? hits + ' hits!' : 'Hit!') : 'Splash', hits ? 'hit' : 'miss'); }
    this.o.sfx && this.o.sfx(res === 'm' ? 'splash' : 'hit', { pan: x / 6 });
    const gen = this.gen;
    if (b.last && sh.sunk && sh.sunk.length) this.after(0.25, () => {
      if (gen !== this.gen) return; this.sinking = Math.max(0, this.sinking - 1);
      for (const s of sh.sunk) {
        const L = LEN[s.i], cc = s.v >> 1, d = s.v & 1; const [sx0, sz0] = cellXZ(cc); const mx = sx0 + (d ? 0 : (L - 1) / 2), mz = sz0 + (d ? (L - 1) / 2 : 0);
        const old = this.ships.get(s.i); if (old) { this.layer.remove(old); this.ships.delete(s.i); }
        this.addShip(s.i, s.v, true, true);
        for (let k = 0; k < L; k++) this.after(k * 0.12, () => this.explode(sx0 + (d ? 0 : k), sz0 + (d ? k : 0), 0.8));
        this.labelAt(mx, mz, 'Sunk!', 'sunk');
        this.bubbles(mx, mz, L);
      }
      this.o.sfx && this.o.sfx('sink', {});
      this.shake = Math.max(this.shake, 0.22);
      { const s = sh.sunk[0], cc = s.v >> 1, d = s.v & 1, [ax, az] = cellXZ(cc), h = (LEN[s.i] - 1) / 2; this.cine({ look: new THREE.Vector3(ax + (d ? 0 : h), .5, az + (d ? h : 0)), zoom: .36, tilt: .4, yaw: .3, dur: 5.2 }); }
      // marks on the wreck now read as sunk
      if (this.state) this.update(this.state);
    });
  }
  splash(x, z) {
    const n = reduced() ? 30 : 80;
    for (let k = 0; k < n; k++) { const a = rnd(0, 6.283), r = rnd(0, .14), col = k < 34, up = col ? rnd(3, 5.2) : rnd(1.4, 2.6);
      this.smkP.emit({ p: [x + Math.cos(a) * r, .06, z + Math.sin(a) * r], v: [Math.cos(a) * (col ? rnd(.1, .5) : rnd(.6, 1.4)), up, Math.sin(a) * (col ? rnd(.1, .5) : rnd(.6, 1.4))], g: 8, life: rnd(.7, 1.1), c0: [.96, 1, 1], c1: [.75, .92, 1], a0: 1, a1: 0, s0: rnd(.14, .3), s1: rnd(.3, .5), drag: .35 }); }
    for (let k = 0; k < 22; k++) { const a = rnd(0, 6.283); this.smkP.emit({ p: [x, .06, z], v: [Math.cos(a) * rnd(1.2, 2.4), rnd(.3, .9), Math.sin(a) * rnd(1.2, 2.4)], g: 3, life: rnd(.6, .9), c0: [1, 1, 1], a0: .9, a1: 0, s0: .2, s1: .45, drag: 2.5 }); }
    this.ripple(x, z, 0xffffff, 1.6); this.after(0.15, () => this.ripple(x, z, 0xe8fbff, 1.1));
  }
  ripple(x, z, color, size) {
    const T = textures(); const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: T.ring, color, transparent: true, depthWrite: false, toneMapped: false }));
    m.position.set(x, 0.05, z); m.renderOrder = 3; this.scene.add(m);
    this.anims.push({ t: 0, dur: 1.1, f: k => { const s = 0.2 + size * ease(k); m.scale.set(s, 1, s); m.material.opacity = 0.9 * (1 - k); }, done: () => { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } });
  }
  explode(x, z, power) {
    const n = Math.round((reduced() ? 18 : 40) * power);
    this.flash.position.set(x, 0.7, z); this.flash.intensity = 60 * power; this.flashT = 0.45;
    for (let k = 0; k < 5; k++) this.addP.emit({ p: [x, .25, z], v: [rnd(-.3, .3), rnd(.3, 1), rnd(-.3, .3)], life: .28, c0: [1, .78, .4], c1: [1, .35, .08], a0: .85, a1: 0, s0: .9 * power, s1: 1.7 * power });
    for (let k = 0; k < n; k++) { const a = rnd(0, 6.283), sp = rnd(.4, 2.2) * power; const C = FIRE[k % 3];
      this.addP.emit({ p: [x + rnd(-.1, .1), rnd(.1, .3), z + rnd(-.1, .1)], v: [Math.cos(a) * sp, rnd(.8, 2.4) * power, Math.sin(a) * sp], g: 1.2, drag: 2.2, life: rnd(.4, .9), c0: C, c1: [.5, .08, .02], a0: 1, a1: 0, s0: rnd(.4, .75) * power, s1: rnd(.08, .2) }); }
    for (let k = 0; k < n * .6; k++) { const a = rnd(0, 6.283), sp = rnd(2, 5) * power;
      this.addP.emit({ p: [x, .25, z], v: [Math.cos(a) * sp, rnd(1.5, 4.5), Math.sin(a) * sp], g: 9, drag: .6, life: rnd(.4, .9), c0: [1, .9, .5], c1: [1, .4, .1], a0: 1, a1: 0, s0: .07, s1: .03 }); }
    for (let k = 0; k < n * .5; k++) { const a = rnd(0, 6.283);
      this.smkP.emit({ p: [x + rnd(-.2, .2), rnd(.2, .5), z + rnd(-.2, .2)], v: [Math.cos(a) * rnd(.1, .5) + .25, rnd(.5, 1.3), Math.sin(a) * rnd(.1, .5) - .1], drag: .8, life: rnd(1.8, 3), c0: [.2, .18, .17], c1: [.45, .44, .43], a0: .8, a1: 0, s0: rnd(.45, .75) * power, s1: rnd(1.3, 2) * power }); }
    this.splinters(x, z, Math.round(8 * power));
    this.ripple(x, z, 0xffd9a0, 1.2 * power);
    this.shake = Math.max(this.shake, reduced() ? 0 : 0.12 * power);
  }
  splinters(x, z, n) {
    if (!this.plank) { this.plank = new THREE.BoxGeometry(0.16, 0.035, 0.05); this.plankM = new THREE.MeshStandardMaterial({ color: 0x6b4122, roughness: .8 }); }
    for (let k = 0; k < n; k++) { const m = new THREE.Mesh(this.plank, this.plankM); m.castShadow = true; m.position.set(x, .3, z); const a = rnd(0, 6.283), sp = rnd(1, 3);
      this.debris.push({ m, v: new THREE.Vector3(Math.cos(a) * sp, rnd(2, 4.5), Math.sin(a) * sp), w: new THREE.Vector3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), t: 0 }); this.scene.add(m); }
  }
  bubbles(x, z, L) {
    let n = 0; const tick = () => { if (n++ > 22) return; for (let k = 0; k < 3; k++) this.smkP.emit({ p: [x + rnd(-L / 2, L / 2) * .8, .05, z + rnd(-.3, .3)], v: [0, rnd(.2, .5), 0], life: rnd(.5, .9), c0: [.85, .97, 1], a0: .7, a1: 0, s0: .05, s1: .16 }); this.after(0.12, tick); };
    tick();
  }
  spyglass(sh) {
    const c = sh.cells[(sh.cells.length / 2) | 0] ?? sh.cells[0]; const [x, z] = cellXZ(c);
    for (let k = 0; k < 3; k++) this.after(k * 0.18, () => this.ripple(x, z, 0xffd34d, 3.4));
    for (let k = 0; k < 40; k++) { const a = rnd(0, 6.283), r = rnd(0, 1.5); this.addP.emit({ p: [x + Math.cos(a) * r, .1, z + Math.sin(a) * r], v: [0, rnd(.3, 1), 0], life: rnd(.6, 1.2), c0: [1, .85, .35], c1: [1, .6, .1], a0: .9, a1: 0, s0: .12, s1: .03 }); }
    this.o.sfx && this.o.sfx('spy', {});
  }
  label(c, txt, cls) { const [x, z] = cellXZ(c); this.labelAt(x, z, txt, cls); }
  labelAt(x, z, txt, cls) {
    const el = document.createElement('div'); el.className = 'fxl ' + cls; el.textContent = txt;
    this.fx.appendChild(el); const L = { el, p: new THREE.Vector3(x, 0.5, z) }; this.labels.push(L); this.pin(L);
    setTimeout(() => el.remove(), 1500);
  }
  pin(L) { const v = L.p.clone().project(this.cam); L.el.style.left = ((v.x + 1) / 2 * 100) + '%'; L.el.style.top = ((1 - v.y) / 2 * 100) + '%'; }
  /* what the sea mirrors: the same view from under the water, with everything below the surface cut away */
  reflect() {
    const r = this.renderer, cam = this.cam, m = this.mcam;
    cam.updateMatrixWorld();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); dir.y = -dir.y;
    m.up.set(0, 1, 0).applyQuaternion(cam.quaternion); m.up.y = -m.up.y;
    m.position.set(cam.position.x, -cam.position.y, cam.position.z); m.lookAt(dir.add(m.position)); m.updateMatrixWorld();
    m.projectionMatrix.copy(cam.projectionMatrix); m.projectionMatrix.elements[8] *= -1;   // the mirror's picture is flipped left to right
    this.wu.uMirror.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // tilt the near plane onto the water (oblique clipping); Plane turns the vector it is given, so it gets its own copy
    const pl = new THREE.Plane(UP.clone(), 0).applyMatrix4(m.matrixWorldInverse), c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), e = m.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1 - .002; e[14] = c.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    const hide = [this.water, this.shadows, this.sky, this.reticle, ...this.gulls.map(q => q.g)].filter(o => o.visible);
    hide.forEach(o => o.visible = false);
    const pts = [this.addP, this.smkP].map(p => p.mat.uniforms.uScale), was = pts[0].value, shrink = this.mirror.height / r.domElement.height;
    pts.forEach(u => u.value = was * shrink);
    r.shadowMap.autoUpdate = false; r.setClearColor(0x000000, 0); r.setRenderTarget(this.mirror); r.clear(); r.render(this.scene, m);
    r.setRenderTarget(null); r.setClearColor(0x000000, 1); r.shadowMap.autoUpdate = true;
    hide.forEach(o => o.visible = true); pts.forEach(u => u.value = was);
  }
  /* --------- loop */
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.t += dt;
    if (document.hidden) return;
    const t = this.t, still = reduced();
    this.wu.uTime.value = t; SHIP_U.uTime.value = still ? 0 : t;
    if (this.wantIntro && this.visible) { this.wantIntro = false; this.cine(this.flags ? this.cam.aspect < 1.2 ? { intro: true, look: new THREE.Vector3(.2, 1.2, 6.6), zoom: .5, tilt: .5, yaw: .55, dur: 5 } : { intro: true, look: new THREE.Vector3(-5.6, 1.25, 1), zoom: .52, tilt: .56, yaw: 1.02, dur: 5 } : { intro: true, look: new THREE.Vector3(0, .9, -.4), zoom: .3, tilt: .5, yaw: -.6, dur: 4.2 }); }
    // anims
    for (let i = this.anims.length - 1; i >= 0; i--) { const a = this.anims[i]; a.t += dt; const k = Math.min(1, a.t / a.dur); a.f(k); if (k >= 1) { this.anims.splice(i, 1); a.done && a.done(); } }
    // balls
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i]; b.t += dt; const k = Math.min(1, b.t / b.dur);
      const p = b.from.clone().lerp(b.to, k); p.y += b.peak * 4 * k * (1 - k) * (1 - 0.15 * k);
      b.mesh.position.copy(p); b.mesh.rotation.x += dt * 9;
      b.shadow.position.set(p.x, 0.05, p.z); b.shadow.scale.setScalar(0.6 + 1.2 * k); b.shadow.material.opacity = 0.1 + 0.25 * k;
      b.trail += dt; if (b.trail > 0.016) { b.trail = 0; this.addP.emit({ p: [p.x, p.y, p.z], v: [0, 0, 0], life: .18, c0: [1, .7, .3], c1: [1, .3, .05], a0: .7, a1: 0, s0: .16, s1: .04 }); this.smkP.emit({ p: [p.x, p.y, p.z], v: [rnd(-.05, .05), rnd(0, .1), rnd(-.05, .05)], life: .7, c0: [.92, .9, .88], c1: [.7, .7, .7], a0: .45, a1: 0, s0: .07, s1: .26 }); }
      if (k >= 1) { this.balls.splice(i, 1); this.impact(b); }
    }
    // debris
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]; d.t += dt; d.v.y -= 9 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt;
      if (d.m.position.y < 0.03 && d.v.y < 0) { if (!d.wet) { d.wet = 1; for (let k = 0; k < 4; k++) this.smkP.emit({ p: [d.m.position.x, .05, d.m.position.z], v: [rnd(-.3, .3), rnd(.6, 1.2), rnd(-.3, .3)], g: 6, life: .4, c0: [1, 1, 1], a0: .8, a1: 0, s0: .05, s1: .1 }); } d.v.set(d.v.x * .2, -0.05, d.v.z * .2); d.w.multiplyScalar(0.9); }
      if (d.t > 3.2) { this.scene.remove(d.m); this.debris.splice(i, 1); }
    }
    // persistent fires and smoke
    for (const [c, g] of this.fires) {
      const f = g.userData.fire; f.acc += dt; const rate = f.smoke ? 0.16 : 0.03;
      while (f.acc > rate) { f.acc -= rate; const [x, z] = cellXZ(c);
        if (!f.smoke) { const C = FIRE[(Math.random() * 3) | 0]; this.addP.emit({ p: [x + rnd(-.13, .13), f.y + rnd(0, .05), z + rnd(-.13, .13)], v: [rnd(-.08, .08) + .05, rnd(.5, 1), rnd(-.08, .08)], life: rnd(.4, .7), c0: C, c1: [.6, .08, .02], a0: .95, a1: 0, s0: rnd(.3, .46), s1: .05 });
          if (Math.random() < .35) this.smkP.emit({ p: [x, f.y + .35, z], v: [rnd(.1, .3), rnd(.4, .7), rnd(-.15, .05)], life: rnd(1.4, 2.2), c0: [.16, .15, .14], c1: [.4, .4, .4], a0: .5, a1: 0, s0: .25, s1: .8, drag: .3 });
          if (Math.random() < .1) this.addP.emit({ p: [x, f.y + .2, z], v: [rnd(-.3, .3), rnd(1, 1.8), rnd(-.3, .3)], g: .8, life: .8, c0: [1, .7, .3], a0: 1, a1: 0, s0: .04, s1: .02 });
        } else this.smkP.emit({ p: [x + rnd(-.1, .1), .1, z + rnd(-.1, .1)], v: [rnd(.05, .2), rnd(.25, .5), rnd(-.1, .05)], life: rnd(1.6, 2.6), c0: [.3, .29, .28], c1: [.55, .55, .55], a0: .35, a1: 0, s0: .2, s1: .7, drag: .2 });
      }
      if (g.userData.float) { const b = g.userData.float; b.position.y = 0.02 + 0.02 * Math.sin(t * 2 + c); }
    }
    for (const o of this.markers.values()) if (o.obj.userData.spin) o.obj.userData.spin.rotation.y += dt * 0.15;
    // ships bob
    const amp = still ? 0.3 : 1;
    for (const o of [...this.ships.values(), ...(this.ghost ? [this.ghost] : [])]) {
      const u = o.userData; if (u.sunk) continue; const b = u.bob, ph = u.ph;
      b.position.y = 0.012 * amp * Math.sin(t * 1.5 + ph); b.rotation.x = 0.04 * amp * Math.sin(t * 1.1 + ph) / Math.sqrt(u.L); b.rotation.z = 0.018 * amp * Math.sin(t * 0.8 + ph * 1.7) / u.L;
    }
    // flagships, rowboats and gulls
    if (this.flags) for (const F of Object.values(this.flags)) {
      F.kick *= Math.pow(.05, dt);
      F.bob.position.y = .03 * amp * Math.sin(t * 1.2 + F.ph); F.bob.rotation.x = .022 * amp * Math.sin(t * .9 + F.ph) - .11 * F.kick; F.bob.rotation.z = .012 * amp * Math.sin(t * .7 + F.ph);
    }
    for (const b of this.floats) { b.position.y = .03 * amp * Math.sin(t * 1.9 + b.userData.ph); b.rotation.z = .09 * amp * Math.sin(t * 1.3 + b.userData.ph); }
    if (this.row) {
      const R = this.row, a = t * .075; R.mixer.update(still ? 0 : dt);
      R.g.position.set(6.9 + .55 * Math.cos(a * 2), .02 * Math.sin(t * 2), 4.7 + .9 * Math.sin(a * 2)); R.g.rotation.y = Math.atan2(-.9 * Math.cos(a * 2), -.55 * Math.sin(a * 2));
    }
    for (let i = this.survivors.length - 1; i >= 0; i--) {
      const s = this.survivors[i]; s.t += dt; s.mixer.update(dt); s.g.position.addScaledVector(s.dir, dt * .42);
      if (s.t > 16) { this.scene.remove(s.g); this.survivors.splice(i, 1); }
    }
    for (const q of this.gulls) {
      const a = q.ph + t * q.sp; q.g.position.set(q.cx + Math.cos(a) * q.rad, q.y + .25 * Math.sin(t * .7 + q.ph), q.cz + Math.sin(a) * q.rad);
      q.g.rotation.y = -a - Math.sign(q.sp) * Math.PI / 2;
      const flap = .55 * Math.sin(t * 7 + q.ph) * (.5 + .5 * Math.sin(t * .6 + q.ph * 3)); q.l.rotation.x = -flap; q.r.rotation.x = flap;
    }
    this.reticle.rotation.y += dt * 0.9; const rs = 1 + 0.06 * Math.sin(t * 6); this.reticle.scale.set(rs, 1, rs);
    if (this.flashT > 0) { this.flashT -= dt; this.flash.intensity *= Math.pow(0.02, dt); if (this.flashT <= 0) this.flash.intensity = 0; }
    this.addP.update(dt); this.smkP.update(dt);
    this.camera(dt);
    this.rise(dt);
    if (this.labels.length) { this.cam.updateMatrixWorld(); this.labels = this.labels.filter(l => l.el.isConnected); this.labels.forEach(l => this.pin(l)); }
    if (!this.visible) return;
    if (this.dim) this.wu.uRefOn.value = Math.max(0, this.wu.uRefOn.value - dt * .7);
    this.pace(dt); this.draw();
  }
  draw() { this.drawn = true; if (this.mirror && this.wu.uRefOn.value) this.reflect(); this.renderer.render(this.scene, this.cam); }
  /* Keeps it fluid. A slow phone gets a slightly softer picture, then no shadows, then no reflections.
     If a softer picture doesn't help, the screen itself is held back (battery saver), and it stays sharp. */
  pace(dt) {
    this.perf = (this.perf || 0) * .97 + dt * .03; this.pf = (this.pf || 0) + 1; if (this.pf < 100) return;
    const r = this.renderer, pr = r.getPixelRatio(), set = v => { this.sharp = v; this.resize(true); }, was = this.tried; this.tried = null;
    if (was && this.perf < .04 && this.perf > was.perf * .88) { this.kept = true; set(was.pr); }
    else if (!this.kept && this.perf > .023 && pr > 1.3) { this.tried = { pr, perf: this.perf }; set(Math.max(1.25, pr * .8)); }
    else if (this.perf > .04) { if (pr > 1.01) set(Math.max(1, pr * .7)); else if (r.shadowMap.enabled) { r.shadowMap.enabled = false; this.scene.traverse(m => { if (m.material) m.material.needsUpdate = true; }); } else this.dim = true; }
    else return;
    this.pf = 0;
  }
  dispose() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.io.disconnect(); if (this.mirror) this.mirror.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); this.fx.remove(); }
}

function supported() { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { return false; } }
window.Sea3D = { supported, load, view: (host, o) => new View(host, o), version: 2 };
window.dispatchEvent(new Event('sea3d'));

