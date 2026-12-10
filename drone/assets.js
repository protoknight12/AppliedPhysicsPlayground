// Drone Workshop — model loading and materials. Models are Blender-made, triangulated GLBs in ./models;
// materials are swapped by name for procedural textures (carbon weave, cutting mat, pegboard, wood) and per-part colours.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();
export let ANCHORS = {};

export const MODEL_LIST = ['motor', 'prop2', 'prop3', 'f3', 'f5', 'f7', 'f450', 'f550', 'f680', 'f1000', 'w_trainer', 'w_flying', 'w_lr', 'w_glider', 'v_16', 'v_24',
  'fc20', 'fc30', 'esc20', 'esc30', 'esc_single', 'cell', 'xt60', 'rx', 'ant_t', 'ant_div', 'ant_900', 'ant_stub', 'gps', 'cam_analog', 'cam_digital', 'cam_action', 'cam_gimbal', 'cam_mapping',
  'payload', 'servo', 'standoff', 'hex15', 'hex20', 'hex25', 'phillips', 'iron', 'iron_stand', 'propwrench', 'zipties', 'strap', 'gluegun', 'pliers', 'threadlock', 'smoke', 'bench', 'tree', 'pine', 'gate', 'pad'];

export async function loadAll(onProgress) {
  ANCHORS = await (await fetch('models/anchors.json')).json();
  let n = 0;
  await Promise.all(MODEL_LIST.map(name => new Promise(res => loader.load(`models/${name}.glb`, g => {
    const root = g.scene; root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.material = fixMat(o.material); } });
    cache.set(name, root); onProgress && onProgress(++n / MODEL_LIST.length, name); res();
  }, undefined, () => { console.warn('model failed', name); cache.set(name, new THREE.Group()); res(); }))));
}

// Clone a model; materials are shared unless `tint` asks for per-instance colours ({ materialName: color | {color, opacity, ...} }).
export function model(name, tint) {
  const src = cache.get(name); if (!src) return new THREE.Group();
  const o = src.clone(true);
  o.userData.kind = name;
  if (tint) o.traverse(m => {
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const out = mats.map(mt => { const t = tint[mt.name]; if (t == null) return mt; const c = mt.clone(); if (typeof t === 'object' && !(t instanceof THREE.Color)) Object.assign(c, t.props || {}), t.color != null && c.color.set(t.color); else c.color.set(t); return c; });
    m.material = Array.isArray(m.material) ? out : out[0];
  });
  return o;
}

// ---------- procedural textures ----------
function canvasTex(w, h, draw, { repeat = 1, srgb = true } = {}) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(repeat, repeat); return t;
}
export const TEX = {};
function makeTextures() {
  // 2×2 twill carbon weave
  TEX.carbon = canvasTex(256, 256, (c, w) => {
    const n = 8, s = w / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const hor = ((i + j) >> 1) % 2 === 0;
      const g = hor ? c.createLinearGradient(i * s, j * s, i * s, (j + 1) * s) : c.createLinearGradient(i * s, j * s, (i + 1) * s, j * s);
      g.addColorStop(0, '#16181b'); g.addColorStop(0.5, '#3a3e44'); g.addColorStop(1, '#16181b');
      c.fillStyle = g; c.fillRect(i * s, j * s, s, s);
    }
  });
  TEX.carbon.repeat.set(1, 1);
  // cutting mat: green with a 1 cm grid, 5 cm major lines, mm ruler on the edges (texture spans 1 m)
  TEX.mat = canvasTex(2048, 2048, (c, w) => {
    c.fillStyle = '#1d6247'; c.fillRect(0, 0, w, w);
    const px = w / 100;
    for (let i = 0; i <= 100; i++) {
      c.strokeStyle = i % 5 === 0 ? 'rgba(220,240,230,.42)' : 'rgba(220,240,230,.16)'; c.lineWidth = i % 5 === 0 ? 2 : 1;
      c.beginPath(); c.moveTo(i * px, 0); c.lineTo(i * px, w); c.stroke(); c.beginPath(); c.moveTo(0, i * px); c.lineTo(w, i * px); c.stroke();
    }
    c.strokeStyle = 'rgba(220,240,230,.25)'; c.lineWidth = 2;
    for (const a of [30, 45, 60]) { c.beginPath(); c.moveTo(0, w); c.lineTo(Math.cos(a * Math.PI / 180) * w * 1.5, w - Math.sin(a * Math.PI / 180) * w * 1.5); c.stroke(); }
    c.fillStyle = 'rgba(220,240,230,.5)'; c.font = '600 18px Inter, sans-serif';
    for (let i = 0; i <= 100; i += 5) c.fillText(String(i), i * px + 3, 20);
  });
  TEX.mat.repeat.set(1 / 40, 1 / 40); TEX.mat.offset.set(0.5, 0.5);
  TEX.wood = canvasTex(512, 512, (c, w) => {
    c.fillStyle = '#9a6b43'; c.fillRect(0, 0, w, w);
    for (let i = 0; i < 160; i++) { const y = Math.random() * w; c.strokeStyle = `rgba(${Math.random() < 0.5 ? '60,35,15' : '200,150,100'},${0.05 + Math.random() * 0.12})`; c.lineWidth = 1 + Math.random() * 3; c.beginPath(); c.moveTo(0, y); for (let x = 0; x <= w; x += 32) c.lineTo(x, y + Math.sin(x / 60 + i) * 4); c.stroke(); }
  });
  TEX.wood.repeat.set(1 / 20, 1 / 20);
  TEX.peg = canvasTex(64, 64, (c, w) => { c.fillStyle = '#c9b089'; c.fillRect(0, 0, w, w); c.fillStyle = '#3a2c1c'; c.beginPath(); c.arc(w / 2, w / 2, 7, 0, 7); c.fill(); c.fillStyle = 'rgba(0,0,0,.08)'; c.fillRect(0, 0, w, 1); });
  TEX.peg.repeat.set(1, 1);
  TEX.foam = canvasTex(256, 256, (c, w) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, w); for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; c.beginPath(); c.arc(Math.random() * w, Math.random() * w, 1 + Math.random() * 2.5, 0, 7); c.fill(); } });
  TEX.foam.repeat.set(1 / 4, 1 / 4);
}

const shared = {};
function fixMat(m) {
  if (Array.isArray(m)) return m.map(fixMat);
  if (!TEX.carbon) makeTextures();
  const key = m.name;
  if (shared[key]) return shared[key];
  let out = m;
  if (key === 'carbon') { out = new THREE.MeshStandardMaterial({ name: key, color: 0xffffff, map: TEX.carbon, roughness: 0.32, metalness: 0.25 }); }
  else if (key === 'cutmat') out = new THREE.MeshStandardMaterial({ name: key, map: TEX.mat, roughness: 0.85 });
  else if (key === 'wood') out = new THREE.MeshStandardMaterial({ name: key, map: TEX.wood, roughness: 0.62 });
  else if (key === 'pegboard') out = new THREE.MeshStandardMaterial({ name: key, map: TEX.peg, roughness: 0.85 });
  else if (key.startsWith('foam')) { out = m.clone(); out.map = TEX.foam; out.roughness = 0.8; }
  else if (key === 'prop') { out = m.clone(); out.transparent = true; out.opacity = 0.92; out.roughness = 0.3; }
  else if (key === 'canopy' || key === 'lens') { out = m.clone(); out.roughness = 0.05; out.metalness = 0.3; }
  else if (key === 'bulb_glass') { out = m.clone(); out.transparent = true; out.opacity = 0.45; out.depthWrite = false; }
  shared[key] = out; out.name = key;
  return out;
}

// ---------- three-side geometry for packs ----------
let RoundedBox = null;
export async function initGeometry() { RoundedBox = (await import('three/addons/geometries/RoundedBoxGeometry.js')).RoundedBoxGeometry; }

export function batteryDims(bat) {
  if (bat.chem === 'liion') return { L: 0.071 + 0.008, W: bat.s * 0.0212 + 0.004, H: bat.p * 0.0212 + 0.004 };
  const V = bat.mass / 2.05 * 1e-6;                         // m³ (pack density ≈ 2 g/cm³)
  const H = Math.min(0.062, 0.012 + bat.s * 0.0052);
  const L = Math.sqrt(V / (0.5 * H)), W = 0.5 * L;
  return { L, W, H };
}
function labelTex(bat, color) {
  return canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = color; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(0, h * 0.62, w, h * 0.38);
    c.fillStyle = '#fff'; c.font = '700 64px "Inter Tight", Inter, sans-serif'; c.fillText(bat.chem === 'liion' ? `${bat.s}S${bat.p}P` : `${bat.s}S`, 24, 82);
    c.font = '600 44px "JetBrains Mono", monospace'; c.fillText(`${bat.cap} mAh`, 24, 146);
    c.font = '500 34px "JetBrains Mono", monospace'; c.fillStyle = 'rgba(255,255,255,.85)';
    c.fillText(`${(bat.s * bat.ch.nom).toFixed(1)} V · ${bat.chem === 'liion' ? bat.imax.toFixed(0) + ' A' : bat.c + 'C'} · ${bat.ch.name}`, 24, 214);
  }, { repeat: 1 });
}
const CHEM_COL = { lipo: '#26303d', lihv: '#3d2647', liion: '#1f4d35' };
export function batteryMesh(bat) {
  const { L, W, H } = batteryDims(bat), g = new THREE.Group();
  if (bat.chem === 'liion') {
    const wrap = new THREE.MeshStandardMaterial({ color: 0x2a6f8a, roughness: 0.35, transparent: true, opacity: 0.55, depthWrite: false });
    for (let i = 0; i < bat.s; i++) for (let j = 0; j < bat.p; j++) {
      const c = model('cell'); c.rotation.z = -Math.PI / 2;     // cell axis (+Y) → +X
      c.position.set(-0.0355, -H / 2 + 0.0126 + j * 0.0212, -W / 2 + 0.0126 + i * 0.0212); g.add(c);
    }
    const shell = new THREE.Mesh(new RoundedBox(L, H, W, 3, 0.004), wrap); g.add(shell);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.7, W * 0.7), new THREE.MeshStandardMaterial({ map: labelTex(bat, CHEM_COL.liion), roughness: 0.5, transparent: true, opacity: 0.95 }));
    lab.rotation.x = -Math.PI / 2; lab.position.y = H / 2 + 0.0004; g.add(lab);
  } else {
    const body = new THREE.Mesh(new RoundedBox(L, H, W, 3, Math.min(0.006, H * 0.2)), new THREE.MeshStandardMaterial({ color: CHEM_COL[bat.chem], roughness: 0.45, metalness: 0.05 }));
    body.castShadow = body.receiveShadow = true; g.add(body);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.86, W * 0.8), new THREE.MeshStandardMaterial({ map: labelTex(bat, CHEM_COL[bat.chem]), roughness: 0.5 }));
    lab.rotation.x = -Math.PI / 2; lab.position.y = H / 2 + 0.0004; g.add(lab);
  }
  // lead + XT60 out of the back end
  const x = model('xt60'); x.rotation.y = Math.PI / 2; x.position.set(-L / 2 - 0.035, 0, 0); g.add(x);
  g.userData.dims = { L, W, H };
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// Ghost material for "place it here" previews.
export const ghostMat = new THREE.MeshBasicMaterial({ color: 0x7cc8ff, transparent: true, opacity: 0.4, depthWrite: false });
export function ghostOf(obj) {
  const g = obj.clone(true);
  g.traverse(o => { if (o.isMesh) { o.material = ghostMat; o.castShadow = false; o.receiveShadow = false; } });
  return g;
}
