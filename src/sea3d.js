/* Cannon Cove 3D sea: three.js board views with water, ships, islands and battle effects. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const KINDS = ['galleon', 'frigate', 'brig', 'schooner', 'sloop'];
const LEN = [5, 4, 3, 3, 2];
const COLS = 'ABCDEFGHIJ';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const cellXZ = c => [(c % 10) - 4.5, ((c / 10) | 0) - 4.5];

/* ---------------------------------------------------------------- shared assets */
let LIB = null, LOADING = null, ENV = null;
function load(base) {
  if (LOADING) return LOADING;
  const gl = new GLTFLoader();
  // the pack ships as base64 inside a script: it loads anywhere a script can (sandboxed hosts included) and gzips well
  const pack = () => new Promise((res, rej) => {
    if (window.__coveGLB) return res(window.__coveGLB);
    const sc = document.createElement('script'); sc.src = base + 'models/cove.js'; sc.async = true;
    sc.onload = () => window.__coveGLB ? res(window.__coveGLB) : rej(new Error('empty model pack')); sc.onerror = () => rej(new Error('model pack failed to load'));
    document.head.appendChild(sc);
  });
  LOADING = pack().then(b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); window.__coveGLB = null; return u.buffer; })
    .then(bin => new Promise((res, rej) => gl.parse(bin, '', g => {
    LIB = {};
    g.scene.updateMatrixWorld(true);
    for (const n of [...KINDS, ...KINDS.map(k => k + '_x'), 'isle0', 'isle1', 'isle2', 'isle3', 'ball', 'barrel', 'crate', 'cannon', 'chest']) {
      const o = g.scene.getObjectByName(n);
      if (!o) { console.warn('missing model', n); continue; }
      const wrap = new THREE.Group(); const c = o.clone(true);
      c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale);
      wrap.add(c);
      wrap.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = n.startsWith('isle'); if (m.material) { m.material.envMapIntensity = 0.55; } } });
      LIB[n] = wrap;
    }
    res(LIB);
  }, rej)));
  return LOADING;
}
const model = n => LIB && LIB[n] ? LIB[n].clone(true) : new THREE.Group();

function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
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
const WATER_VS = `
uniform float uTime; varying vec3 vPos;
float wave(vec2 p, float t){ return 0.008*sin(p.x*1.3+t*1.6) + 0.006*sin(p.y*1.7-t*1.25+p.x*.4) + 0.004*sin((p.x+p.y)*2.6+t*2.3); }
void main(){ vec3 p = position; vec4 w = modelMatrix*vec4(p,1.); w.y += wave(w.xz,uTime); vPos=w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`;
const WATER_FS = `
uniform float uTime, uNight; uniform vec3 uDeep, uMid, uLagoon, uFoam, uSky, uSun; uniform sampler2D uDist, uMask;
varying vec3 vPos;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float H(vec2 p,float t){ return vn(p*1.1+vec2(t*.16,t*.07))*.62 + vn(p*2.4-vec2(t*.09,t*.2))*.3 + vn(p*5.3+vec2(-t*.25,t*.12))*.08; }
float caust(vec2 p, float t){ vec2 q=p*2.2; float a=0.; for(int i=0;i<3;i++){ q+=vec2(sin(q.y*1.7+t*.7+float(i)),cos(q.x*1.5-t*.6)); a+=abs(sin(q.x+q.y)); } return pow(clamp(1.-a/3.,0.,1.),6.); }
void main(){
  vec2 p=vPos.xz; float t=uTime;
  float e=.06, h=H(p,t);
  vec3 N=normalize(vec3(-(H(p+vec2(e,0.),t)-h)/e*.13, 1., -(H(p+vec2(0.,e),t)-h)/e*.13));
  vec2 cell=p+5.; vec2 uv=clamp(cell/10.,0.,1.);
  float d=texture2D(uDist,uv).r*3.;
  float inb=step(0.,cell.x)*step(cell.x,10.)*step(0.,cell.y)*step(cell.y,10.);
  float lag=smoothstep(.95,.25,d);
  vec3 col=mix(uDeep,uMid,.35+.45*vn(p*.35+t*.02)+.2*h);
  col=mix(col,uLagoon,lag*.85);
  col+=caust(p*1.2+vec2(t*.05,0.),t)*.2*lag*(1.-uNight*.6);
  vec3 V=normalize(cameraPosition-vPos), L=normalize(uSun), Hh=normalize(L+V);
  float dif=clamp(dot(N,L),0.,1.), nh=max(dot(N,Hh),0.);
  float sp=pow(nh,260.)*.7+pow(nh,30.)*.05;
  float fr=pow(1.-max(dot(N,V),0.),4.);
  col=col*(.82+.22*dif)+uSky*fr*.25+vec3(1.,.96,.88)*sp*(1.-uNight*.4);
  float sh=smoothstep(.42,.3,d)*smoothstep(.1,.2,d);
  float fn=vn(p*7.+vec2(t*.6,-t*.4))*.6+vn(p*15.-t*.5)*.4;
  col=mix(col,uFoam,clamp(sh*smoothstep(.35,.65,fn)*1.3,0.,.85));
  col=mix(col,uFoam,smoothstep(.8,.9,h)*.07*(1.-lag));
  vec2 g=abs(fract(cell)-.5); float m=max(g.x,g.y);
  float lw=fwidth(cell.x)*1.2;
  col=mix(col,vec3(.9,1.,1.),(1.-smoothstep(0.,lw,.5-m))*inb*(.13-uNight*.05));
  vec4 k=texture2D(uMask,(floor(cell)+.5)/10.)*inb;
  float inner=1.-smoothstep(.4,.5,m), edge=smoothstep(.38,.46,m)*(1.-smoothstep(.47,.5,m));
  float pulse=.75+.25*sin(t*5.);
  col=mix(col,vec3(1.),k.g*(.18*inner+.6*edge)*pulse);
  col=mix(col,vec3(1.,.3,.2),k.r*(.07*inner+.4*edge));
  col=mix(col,vec3(1.,.78,.25),k.b*(.28*inner+.7*edge)*(.8+.2*sin(t*3.)));
  col*=mix(.6,1.,smoothstep(7.5,4.8,max(abs(p.x),abs(p.y))));
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* ---------------------------------------------------------------- particles */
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
    this.host = host; this.o = o; this.small = !!o.small;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, this.small ? 1.5 : 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.domElement.className = 'sea3d-cv';
    host.appendChild(r.domElement);
    this.fx = document.createElement('div'); this.fx.className = 'sea3d-fx'; host.appendChild(this.fx);
    const sc = this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); sc.environmentIntensity = 0.65;
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    this.tilt = o.tilt ?? (this.small ? 0.5 : 0.62);
    this.hemi = new THREE.HemisphereLight(0xcfefff, 0xe8c99a, 0.6); sc.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    sun.position.set(-5.5, 9, -4.5); sun.castShadow = true;
    sun.shadow.mapSize.set(this.small ? 1024 : 2048, this.small ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02; sc.add(sun);
    this.flash = new THREE.PointLight(0xffa040, 0, 5, 1.5); sc.add(this.flash);
    const T = textures();
    // water
    this.dist = new THREE.DataTexture(new Uint8Array(40 * 40 * 4), 40, 40); this.dist.magFilter = this.dist.minFilter = THREE.LinearFilter;
    this.mask = new THREE.DataTexture(new Uint8Array(100 * 4), 10, 10); this.mask.magFilter = this.mask.minFilter = THREE.NearestFilter;
    const C = (h) => new THREE.Color(h);
    this.wu = {
      uTime: { value: 0 }, uNight: { value: 0 }, uDeep: { value: C('#0a4f63') }, uMid: { value: C('#11798a') }, uLagoon: { value: C('#3fd0c4') },
      uFoam: { value: C('#f4fbff') }, uSky: { value: C('#bfe9ff') }, uSun: { value: new THREE.Vector3(-0.5, 0.75, -0.4) }, uDist: { value: this.dist }, uMask: { value: this.mask }
    };
    const wg = new THREE.PlaneGeometry(11.6, 11.6, 90, 90); wg.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wg, new THREE.ShaderMaterial({ uniforms: this.wu, vertexShader: WATER_VS, fragmentShader: WATER_FS }));
    sc.add(this.water);
    const shp = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 11.6).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.34 }));
    shp.position.y = 0.022; shp.receiveShadow = true; shp.renderOrder = 1; sc.add(shp);
    this.tray(T);
    // dynamic layers
    this.layer = new THREE.Group(); sc.add(this.layer);
    this.addP = new Particles(this.small ? 900 : 2400, T.soft, true);
    this.smkP = new Particles(this.small ? 900 : 2400, T.puff, false);
    sc.add(this.addP.obj, this.smkP.obj);
    this.reticle = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: T.reticle, transparent: true, depthWrite: false, color: 0xffffff, toneMapped: false }));
    this.reticle.visible = false; this.reticle.renderOrder = 4; sc.add(this.reticle);
    this.balls = []; this.anims = []; this.debris = []; this.fires = new Map(); this.markers = new Map(); this.ships = new Map(); this.isles = new Map(); this.pending = new Map();
    this.state = null; this.key = null; this.gen = 0; this.sinking = 0; this.hover = null; this.shake = 0; this.t = 0; this.last = performance.now();
    this.raycaster = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.bindInput();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
    this.io = new IntersectionObserver(es => { this.visible = es[0].isIntersecting; }); this.io.observe(host); this.visible = true;
    this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop);
  }
  setNight(n) {
    n = n ? 1 : 0; if (this.night === n) return; this.night = n; const u = this.wu;
    u.uNight.value = n;
    u.uDeep.value.set(n ? '#03202c' : '#0a4f63'); u.uMid.value.set(n ? '#0a3d52' : '#11798a'); u.uLagoon.value.set(n ? '#13706f' : '#3fd0c4');
    u.uSky.value.set(n ? '#3a5a8c' : '#bfe9ff'); u.uFoam.value.set(n ? '#b9d4e6' : '#f4fbff');
    this.hemi.color.set(n ? 0x7088c0 : 0xcfefff); this.hemi.groundColor.set(n ? 0x1c2430 : 0xe8c99a); this.hemi.intensity = n ? 0.45 : 0.6;
    this.sun.color.set(n ? 0xa9c2ff : 0xfff1d6); this.sun.intensity = n ? 1.2 : 2.6;
    this.scene.environmentIntensity = n ? 0.3 : 0.65;
  }
  tray(T) {
    const g = new THREE.Group(), w = 11.6, th = 0.55, hgt = 0.62;
    const mat = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.72, metalness: 0.0, color: 0xffffff });
    const side = (x, z, sx, sz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, hgt, sz), mat); m.position.set(x, 0.12 - hgt / 2 + 0.06, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    side(0, -(w / 2 + th / 2), w + th * 2, th); side(0, w / 2 + th / 2, w + th * 2, th);
    side(-(w / 2 + th / 2), 0, th, w); side(w / 2 + th / 2, 0, th, w);
    const brass = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.85, roughness: 0.32 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.16, 16), brass); k.position.set(sx * (w / 2 + th / 2), 0.2, sz * (w / 2 + th / 2)); k.castShadow = true; g.add(k); }
    // coordinates painted on the rim, upright toward the camera
    const glyph = txt => canvasTex(64, 64, (c2, W, H) => {
      c2.font = 'bold 46px "Pirata One", Georgia, serif'; c2.textAlign = 'center'; c2.textBaseline = 'middle';
      c2.fillStyle = 'rgba(40,20,8,.6)'; c2.fillText(txt, W / 2 + 2, H / 2 + 4); c2.fillStyle = '#ffe2a8'; c2.fillText(txt, W / 2, H / 2 + 2);
    });
    const geo = new THREE.PlaneGeometry(0.42, 0.42).rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const a1 = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: glyph(COLS[i]), transparent: true, depthWrite: false }));
      a1.position.set(i - 4.5, 0.186, -(w / 2 + th / 2)); g.add(a1);
      const n1 = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: glyph(String(i + 1)), transparent: true, depthWrite: false }));
      n1.position.set(-(w / 2 + th / 2), 0.186, i - 4.5); g.add(n1);
    }
    this.scene.add(g);
  }
  bindInput() {
    const el = this.renderer.domElement; el.style.touchAction = 'manipulation';
    const cellAt = e => {
      const r = el.getBoundingClientRect(); const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.raycaster.setFromCamera(v, this.cam); const p = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(this.plane, p)) return null;
      const x = Math.floor(p.x + 5), z = Math.floor(p.z + 5); return x >= 0 && x < 10 && z >= 0 && z < 10 ? z * 10 + x : null;
    };
    el.addEventListener('pointermove', e => { const c = cellAt(e); if (c !== this.hover) { this.hover = c; this.paintMask(); this.o.onHover && this.o.onHover(c, e.pointerType); } });
    el.addEventListener('pointerleave', () => { this.hover = null; this.paintMask(); this.o.onHover && this.o.onHover(null); });
    el.addEventListener('click', e => { const c = cellAt(e); if (c != null && this.o.onPick) this.o.onPick(c, e); });
  }
  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false); this.cam.aspect = w / h;
    this.fit(); this.addP.mat.uniforms.uScale.value = this.smkP.mat.uniforms.uScale.value = h * this.renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov) / 2));
  }
  fit() {
    const cam = this.cam, a = this.tilt, dir = new THREE.Vector3(0, Math.cos(a), Math.sin(a));
    const pts = []; for (const x of [-6.2, 6.2]) for (const z of [-6.2, 6.2]) for (const y of [0, 0.3]) pts.push(new THREE.Vector3(x, y, z));
    const look = new THREE.Vector3(0, 0, 0.12);
    let lo = 5, hi = 90;
    for (let i = 0; i < 28; i++) {
      const d = (lo + hi) / 2; cam.position.copy(look).addScaledVector(dir, d); cam.lookAt(look); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      const ok = pts.every(p => { const q = p.clone().project(cam); return Math.abs(q.x) < 0.985 && Math.abs(q.y) < 0.985; });
      if (ok) hi = d; else lo = d;
    }
    cam.position.copy(look).addScaledVector(dir, hi); cam.lookAt(look); this.base = cam.position.clone(); this.look = look;
  }
  /* --------- state */
  update(s) {
    if (!LIB) return;
    const key = s.key || '';
    if (key !== this.key) { this.clearBoard(); this.key = key; this.firstPaint = true; }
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
    this.isles.clear(); this.ships.clear(); this.markers.clear(); this.fires.clear(); this.pending.clear(); this.balls = []; this.gen++; this.sinking = 0;
    this.dropGhost();
  }
  addShip(i, v, sunk, animate, track = true) {
    const outer = new THREE.Group(), inner = model(KINDS[i] + (sunk ? '_x' : ''));
    const L = LEN[i], c = v >> 1, d = v & 1, x = c % 10, y = (c / 10) | 0;
    const cx = d ? x : x + (L - 1) / 2, cy = d ? y + (L - 1) / 2 : y;
    outer.position.set(cx - 4.5, 0, cy - 4.5); outer.rotation.y = d ? -Math.PI / 2 : 0;
    const bob = new THREE.Group(); bob.add(inner); outer.add(bob);
    outer.userData = { i, v, sunk, bob, ph: Math.random() * 6.28, L };
    if (sunk) { bob.position.y = animate ? 0 : -0.06; bob.rotation.x = animate ? 0 : 0.13; bob.rotation.z = animate ? 0 : -0.04; if (animate) this.anims.push({ t: 0, dur: 2.6, f: k => { const e = ease(k); bob.position.y = -0.06 * e; bob.rotation.x = 0.13 * e; bob.rotation.z = -0.04 * e; } }); }
    this.layer.add(outer); if (track) this.ships.set(i, outer);
    return outer;
  }
  dropGhost() { if (!this.ghost) return; this.layer.remove(this.ghost); this.ghost.traverse(m => { if (m.isMesh) m.material.dispose(); }); this.ghost = null; }
  makeGhost(gh) {
    const o = this.addShip(gh.i, gh.v, false, false, false);
    o.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = gh.ok ? 0.62 : 0.45; if (!gh.ok) { m.material.color = new THREE.Color(0xff5040); m.material.emissive = new THREE.Color(0x601008); } m.castShadow = false; } });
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
  launch(c, sh, last, n) {
    const [tx, tz] = cellXZ(c);
    const far = sh.from === 'far';
    const sx = tx * 0.4 + rnd(-1.2, 1.2), sz = far ? -9.5 : 9.5, sy = 2.2;
    const from = new THREE.Vector3(sx, sy, sz), to = new THREE.Vector3(tx, 0.05, tz);
    const dist = from.distanceTo(to), dur = (0.8 + dist * 0.03) * (reduced() ? 0.7 : 1), peak = 1.6 + dist * 0.1;
    if (!this.ballGeo) { this.ballGeo = new THREE.SphereGeometry(0.085, 18, 12); this.ballMat = new THREE.MeshStandardMaterial({ color: 0x1d1d1f, metalness: 0.7, roughness: 0.35 }); }
    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat); mesh.castShadow = true;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    this.scene.add(mesh, shadow);
    if (!n) this.o.sfx && this.o.sfx(far ? 'boom' : 'cannon', { pan: sx / 8 });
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
    const v = new THREE.Vector3(x, 0.5, z).project(this.cam);
    const el = document.createElement('div'); el.className = 'fxl ' + cls; el.textContent = txt;
    el.style.left = ((v.x + 1) / 2 * 100) + '%'; el.style.top = ((1 - v.y) / 2 * 100) + '%';
    this.fx.appendChild(el); setTimeout(() => el.remove(), 1500);
  }
  /* --------- loop */
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.t += dt;
    if (document.hidden) return;
    const t = this.t, still = reduced();
    this.wu.uTime.value = t;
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
    this.reticle.rotation.y += dt * 0.9; const rs = 1 + 0.06 * Math.sin(t * 6); this.reticle.scale.set(rs, 1, rs);
    if (this.flashT > 0) { this.flashT -= dt; this.flash.intensity *= Math.pow(0.02, dt); if (this.flashT <= 0) this.flash.intensity = 0; }
    this.addP.update(dt); this.smkP.update(dt);
    // camera shake
    if (this.shake > 0.001) { this.shake *= Math.pow(0.004, dt); this.cam.position.copy(this.base).add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(this.shake)); this.cam.lookAt(this.look); }
    else if (this.base) this.cam.position.copy(this.base);
    if (!this.visible) return;
    this.renderer.render(this.scene, this.cam);
    this.perf = (this.perf || 0) * 0.97 + dt * 0.03; this.pf = (this.pf || 0) + 1;
    if (this.pf > 90 && this.perf > 0.04) { this.pf = 0; this.perf = 0.02; const r = this.renderer, pr = r.getPixelRatio();
      if (pr > 1.01) { r.setPixelRatio(Math.max(1, pr * 0.7)); this.resize(); } else if (r.shadowMap.enabled) { r.shadowMap.enabled = false; this.scene.traverse(m => { if (m.material) m.material.needsUpdate = true; }); } }
  }
  dispose() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.io.disconnect(); this.renderer.dispose(); this.renderer.domElement.remove(); this.fx.remove(); }
}

function supported() { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { return false; } }
window.Sea3D = { supported, load, view: (host, o) => new View(host, o), version: 1 };
window.dispatchEvent(new Event('sea3d'));
