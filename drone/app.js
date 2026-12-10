// Drone Workshop — bench UI, assembly with tools, live performance readouts, and the test-flight field.
import * as THREE from 'three';
import { createRenderer, AdaptiveResolution, makeEnvironment, mountSettings, FpsMeter, loadingStep, loadingDone, Readout, chips as setChips, camHint, modal, preset, onSettings } from '../shared/three/kit.js';
import { CamRig } from '../shared/three/camrig.js';
import { installTouch } from '../shared/touch.js';
import * as P from './parts.js';
import { analyze, RHO, G } from './physics.js';
import { loadAll, model, initGeometry, ghostOf, ANCHORS } from './assets.js';
import { assemble, trayPose } from './assembly.js';
import { Flight } from './flight.js';
import { MISSIONS, mmss } from './missions.js';
import { mountStand } from './stand.js';
import { Workbench, planStep, layout, fastenerMesh } from './workbench.js';

const $ = id => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lcName = s => /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
const fmt = (x, d = 0) => (x == null || !isFinite(x) ? '—' : x.toFixed(d));
const TYPES = ['camera', 'fpv', 'wing', 'vtol'];

// ---------------------------------------------------------------- state
const LS = 'aps.drone.v1';
const S = (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } })();
S.type ||= 'fpv'; S.builds ||= {}; S.ghosts ||= {}; S.mission ||= 'free'; S.skill ??= false; S.wind ||= 'breeze'; S.xray ??= true; S.repairs ||= 0;
function freshBuild(type) {
  const pre = P.PRESETS[type], sel = {};
  for (const [k, v] of Object.entries(pre)) if (k !== 'battery') sel[k] = v;
  return { sel, bat: { ...pre.battery }, batPos: 0, done: {}, skipped: {}, solder: {}, mistakes: 0 };
}
for (const t of TYPES) S.builds[t] ||= freshBuild(t);
const save = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch { /* storage blocked */ } };
const cur = () => S.builds[S.type];

let B = {}, R = null, STEPS = [];
function resolve() {
  const c = cur(), b = {};
  for (const slot of P.slotsFor(S.type)) {
    if (slot === 'battery') { b.battery = P.makeBattery(c.bat); continue; }
    const id = c.sel[slot]; if (!id) continue;
    b[slot] = P.optionsFor(slot, S.type).find(p => p.id === id) || null;
  }
  b.batPos = c.batPos;
  B = b; R = analyze(S.type, b); STEPS = P.buildSteps(S.type, b);
}
const DEPS = { frame: ['frame'], tl: ['frame', 'motor'], motors: ['frame', 'motor'], pusher: ['frame', 'motor', 'motor2'], servos: ['frame', 'servo'], links: ['frame', 'servo'], esc: ['frame', 'esc'],
  solder_m: ['frame', 'esc', 'motor', 'motor2'], solder_b: ['frame', 'esc'], fc: ['frame', 'fc', 'esc'], rx: ['frame', 'rx', 'fc'], ant: ['frame', 'antenna', 'rx'], cam: ['frame', 'camera'], gps: ['frame', 'gps'],
  payload: ['frame', 'payload'], smoke: ['frame', 'esc'], props: ['frame', 'prop', 'motor'], pprop: ['frame', 'prop', 'prop2', 'motor', 'motor2'], battery: ['frame', 'battery'] };
const sig = id => (DEPS[id] || ['frame']).map(k => k === 'battery' ? JSON.stringify(cur().bat) : cur().sel[k] || '').join('|');
const isDone = st => cur().done[st.id] === sig(st.id);
const isSkipped = st => st.opt && cur().skipped[st.id] === sig(st.id);
const currentStep = () => STEPS.find(st => !isDone(st) && !isSkipped(st));
const built = () => STEPS.length > 0 && !currentStep();

// ---------------------------------------------------------------- renderer & scenes
const canvas = $('gl');
const renderer = createRenderer(canvas, { shadows: true, exposure: 1.05, logDepth: false });
const adaptive = new AdaptiveResolution(renderer, () => resize());
const fps = new FpsMeter();
const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 3000);
const rig = new CamRig(canvas, camera, { minZoom: 0.25, maxZoom: 6 });
const benchScene = new THREE.Scene();
benchScene.background = new THREE.Color(0x15181c);
benchScene.fog = new THREE.Fog(0x15181c, 6, 14);
benchScene.environment = makeEnvironment(renderer, { top: 0x2a2e34, horizon: 0x5a5148, bottom: 0x2a241e, sun: new THREE.Vector3(0.3, 1, 0.4), sunColor: 0xfff0dd, sunPower: 14, sunSize: 0.2 });
benchScene.add(new THREE.HemisphereLight(0xfff4e6, 0x3a3128, 0.55));
const key = new THREE.DirectionalLight(0xffffff, 1.8); key.position.set(1.2, 2.6, 1.8); key.castShadow = true;
Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.4, bottom: -1.2, near: 0.5, far: 6 }); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
benchScene.add(key, key.target);
const lamp = new THREE.SpotLight(0xffe2b8, 6, 3, 0.7, 0.6, 1.2); lamp.position.set(-0.55, 0.52, 0.05); lamp.target.position.set(0, 0, 0.08); benchScene.add(lamp, lamp.target);
const applyShadow = () => { const p = preset(); key.shadow.mapSize.set(p.shadowMap * 2, p.shadowMap * 2); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } };
applyShadow(); onSettings(applyShadow);
let scene = benchScene;

function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// ---------------------------------------------------------------- sound (tiny WebAudio kit)
let AC = null;
function sfx(kind) {
  try {
    AC ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = AC.currentTime, g = AC.createGain(); g.connect(AC.destination);
    const tone = (f, d, type = 'square', v = 0.05, f2) => { const o = AC.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d); const gg = AC.createGain(); gg.gain.setValueAtTime(v, t); gg.gain.exponentialRampToValueAtTime(1e-4, t + d); o.connect(gg).connect(AC.destination); o.start(t); o.stop(t + d); };
    const noise = (d, v = 0.08, hp = 2000) => { const n = AC.createBufferSource(), buf = AC.createBuffer(1, AC.sampleRate * d, AC.sampleRate), a = buf.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length); n.buffer = buf; const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; const gg = AC.createGain(); gg.gain.value = v; n.connect(f).connect(gg).connect(AC.destination); n.start(t); };
    if (kind === 'screw') { for (let i = 0; i < 4; i++) setTimeout(() => tone(900 + i * 120, 0.04, 'square', 0.03), i * 70); }
    else if (kind === 'solder') noise(0.7, 0.06, 3500);
    else if (kind === 'zip') { tone(1800, 0.25, 'sawtooth', 0.025, 600); }
    else if (kind === 'snap') { tone(500, 0.06, 'triangle', 0.08); tone(1200, 0.04, 'square', 0.03); }
    else if (kind === 'bad') { tone(220, 0.18, 'square', 0.05, 140); }
    else if (kind === 'ok') { tone(660, 0.08, 'sine', 0.06); setTimeout(() => tone(990, 0.12, 'sine', 0.06), 80); }
    else if (kind === 'arm') { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.12, 'sine', 0.07), i * 110)); }
    else if (kind === 'boom') { noise(0.9, 0.25, 200); tone(90, 0.6, 'sawtooth', 0.12, 40); }
  } catch { /* audio unavailable */ }
}
// motor hum while flying
let hum = null;
function setHum(on, rpm = 0, load = 0) {
  if (!AC) return;
  if (on && !hum) { const o = AC.createOscillator(), o2 = AC.createOscillator(), g = AC.createGain(), f = AC.createBiquadFilter(); o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 2500; g.gain.value = 0; o.connect(f); o2.connect(f); f.connect(g).connect(AC.destination); o.start(); o2.start(); hum = { o, o2, g }; }
  if (!hum) return;
  const t = AC.currentTime;
  hum.g.gain.setTargetAtTime(on ? Math.min(0.05, 0.012 + load * 0.04) : 0, t, 0.05);
  hum.o.frequency.setTargetAtTime(Math.max(30, rpm / 60 * 0.5), t, 0.05); hum.o2.frequency.setTargetAtTime(Math.max(40, rpm / 60 * 1.5), t, 0.05);
}

// ---------------------------------------------------------------- toast & modal helpers
let toastT = 0;
function toast(text, cls = '') { const el = $('toast'); el.textContent = text; el.className = 'show ' + cls; clearTimeout(toastT); toastT = setTimeout(() => el.className = '', 3800); }
function showMsg(html, buttons) {
  const el = $('msg'); el.innerHTML = html + `<div class="btns">${buttons.map((b, i) => `<button data-i="${i}" class="${b.primary ? 'primary' : ''}">${b.label}</button>`).join('')}</div>`;
  el.querySelectorAll('button').forEach(btn => btn.onclick = () => { modal(el, false); buttons[+btn.dataset.i].fn && buttons[+btn.dataset.i].fn(); });
  modal(el, true);
}

// ---------------------------------------------------------------- bench props: tools on the pegboard
const TOOL_MODEL = { hex15: 'hex15', hex20: 'hex20', hex25: 'hex25', phillips: 'phillips', iron: 'iron', propwrench: 'propwrench', zipties: 'zipties', strap: 'strap', glue: 'gluegun', pliers: 'pliers', threadlock: 'threadlock', smoke: 'smoke' };
const toolObjs = {};
let benchModel = null;
function buildBench() {
  benchModel = model('bench'); benchScene.add(benchModel);
  const stand = model('iron_stand'); stand.position.set(0.34, 0, -0.36); stand.rotation.y = -0.3; benchScene.add(stand);
  let i = 0;
  for (const t of P.TOOLS) {
    if (!TOOL_MODEL[t.id]) continue;
    const o = model(TOOL_MODEL[t.id]); o.userData.tool = t.id;
    const hang = !['threadlock', 'smoke', 'zipties', 'strap'].includes(t.id);
    const home = new THREE.Object3D();
    if (hang) { home.position.set(-0.42 + i * 0.13, t.id === 'glue' ? 0.3 : 0.34, -0.53); home.rotation.set(-Math.PI / 2, 0, 0); i++; }
    else { const k = ['threadlock', 'smoke', 'zipties', 'strap'].indexOf(t.id); home.position.set(-0.36 + k * 0.085, 0.005, -0.36); home.rotation.set(0, 0.4, 0); }
    if (t.id === 'iron') { home.position.set(0.34, 0.035, -0.34); home.rotation.set(-0.7, Math.PI - 0.3, 0); }
    home.updateMatrix();
    o.position.copy(home.position); o.quaternion.copy(home.quaternion);
    toolObjs[t.id] = { obj: o, home, anim: null };
    benchScene.add(o);
  }
  WB.initTools(toolObjs);
}
const camFocus = new THREE.Vector3(); let camFocusOn = false;
const WB = new Workbench({
  scene: benchScene, sfx, toast, puff,
  getTool: () => S.tool, toolName: id => P.TOOL[id].name.toLowerCase(), toolKey: id => P.TOOL[id].key,
  wrong: (have, need) => wrongTool(have, need),
  done: q => { const st = currentStep(); if (st) complete(st, q); },
  skill: () => S.skill, meter: (show, v, sk) => solderMeter(show, v, sk),
  propRev: (key, rev) => { const c = cur(); const set = new Set(c.propRev || []); rev ? set.add(key) : set.delete(key); c.propRev = [...set]; save(); if (rev) toast('That prop is the wrong hand for this motor (check the CW / CCW tags). It fits the shaft, but it will push air the wrong way.', 'warn'); },
  setBatPos: v => { const c = cur(); c.batPos = Math.round(clamp(v, -1, 1) * 100) / 100; save(); resolve(); renderPerf(); toast(`Battery ${c.batPos > 0.15 ? 'forward' : c.batPos < -0.15 ? 'back' : 'centred'} — CG ${R.cgOff != null ? (R.cgOff * 1000).toFixed(0) + ' mm off centre' : R.cgPct != null ? (R.cgPct * 100).toFixed(0) + ' % MAC' : 'updated'}.`, ''); },
  focus: p => { if (p) { camFocus.copy(p); camFocusOn = true; } },
  changed: () => renderStep(),
});

// ---------------------------------------------------------------- assembly in 3D
const root = new THREE.Object3D(); benchScene.add(root);       // assembled pose frame on the mat
let pieces = [], fixings = [], ASM = null;
const disposeObj = o => { o.parent && o.parent.remove(o); };
function placeRoot() {
  const plane = S.type === 'wing' || S.type === 'vtol';
  root.position.set(plane ? -0.05 : 0, 0.004 + (ASM ? ASM.lift : 0), plane ? 0.1 : 0.06);
  root.rotation.set(0, plane ? Math.PI * 0.78 : Math.PI * 0.82, 0);
  root.updateMatrixWorld(true);
}
function worldPose(p) {
  const m = new THREE.Matrix4().compose(p.pos, p.quat, p.scale).premultiply(root.matrixWorld);
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), sc = new THREE.Vector3(); m.decompose(pos, quat, sc);
  return { pos, quat, scale: sc };
}
function rebuild3D() {
  WB.end();
  pieces.forEach(p => disposeObj(p.obj)); fixings.forEach(disposeObj); pieces = []; fixings = [];
  const st = currentStep();
  ASM = assemble(S.type, B, cur().batPos, cur().solder, { propRev: (cur().propRev || []).filter(k => !st || !k.startsWith(st.id + ':')) });
  placeRoot();
  const xr = S.xray && (S.type === 'wing' || S.type === 'vtol');
  const byStep = new Map();
  for (const p of ASM.pieces) {
    const step = STEPS.find(s => s.id === p.step), done = step ? isDone(step) || isSkipped(step) : true;
    p.world = worldPose(p);
    if (p.obj.userData.frame && xr) p.obj.traverse(o => { if (o.isMesh && o.material.name && o.material.name.startsWith('foam')) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.35; o.material.depthWrite = false; o.castShadow = false; } });
    if (!byStep.has(p.step)) byStep.set(p.step, []); byStep.get(p.step).push(p);
    if (!done && !(st && p.step === st.id)) continue;            // later steps stay in the box
    setPose(p.obj, p.world);
    Object.defineProperty(p.obj.userData, 'piece', { value: p, enumerable: false, configurable: true, writable: true });
    benchScene.add(p.obj); pieces.push(p);
  }
  const pctx = stp => ({ type: S.type, B, anchors: ASM.anchors || {}, root, fScale: (ASM.anchors && ASM.anchors.scale) || 1, xt60: xt60World() });
  // screws, solder joints, ties and glue of finished steps stay on the drone
  for (const s2 of STEPS) {
    if (!isDone(s2)) continue;
    const ps = byStep.get(s2.id) || [];
    const plan = planStep(s2, ps, pctx(s2));
    ps.forEach(p => { p.obj.visible = true; });
    const q = cur().solder[s2.id] || 'good';
    for (const a of plan.acts) if (a.k === 'fasten' && a.fx !== 'plug') { const m = fastenerMesh(a.fx, q, a.scale || 1); m.position.copy(a.pos); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.dir); benchScene.add(m); fixings.push(m); }
  }
  // the current step becomes hands-on work
  if (st && B.frame) {
    const ps = byStep.get(st.id) || [];
    const plan = planStep(st, ps, pctx(st));
    const fr = new THREE.Box3(); (byStep.get('frame') || []).forEach(p => fr.expandByObject(p.obj));
    if (st.id === 'frame') plan.items.forEach(it => fr.expandByPoint(it.target.pos));
    const centre = fr.isEmpty() ? root.position.clone() : fr.getCenter(new THREE.Vector3()).setY(root.position.y);
    const radius = fr.isEmpty() ? 0.15 : Math.hypot(fr.max.x - fr.min.x, fr.max.z - fr.min.z) / 2;
    for (const it of plan.items) if (it.kind && it.kind.startsWith('prop')) it.target.need = it.piece ? it.piece.spin : null, it.target.slot = it.piece ? it.piece.slot : 0;
    layout(plan.items, centre, Math.max(0.06, radius), fr.isEmpty() ? 0.06 : Math.max(0.04, centre.z - fr.min.z));
    WB.begin(st, plan);
    if (plan.split) pieces = pieces.filter(p => p !== plan.split);
    propLabels(st, plan);
  } else camFocusOn = false;
  renderStep();
}
function xt60World() { const x = ASM && ASM.pieces.find(p => p.obj.userData.kind === 'xt60'); return x ? x.world.pos.clone().add(new THREE.Vector3(0, 0.006, 0)) : null; }
// CW / CCW tags on loose props and over each motor, so the spin direction is something you can check
const tagTex = new Map();
function tagSprite(text, col) {
  const k = text + col; if (!tagTex.has(k)) { const c = document.createElement('canvas'); c.width = 128; c.height = 56; const g = c.getContext('2d'); g.fillStyle = 'rgba(11,13,16,.78)'; g.beginPath(); g.roundRect(2, 2, 124, 52, 12); g.fill(); g.strokeStyle = col; g.lineWidth = 4; g.stroke(); g.fillStyle = col; g.font = '600 30px JetBrains Mono, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 30); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; tagTex.set(k, t); }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex.get(k), depthTest: false, transparent: true })); sp.scale.set(0.032, 0.014, 1); sp.renderOrder = 8; return sp;
}
const handName = h => h > 0 ? 'CCW' : 'CW';
function propLabels(st, plan) {
  if (st.id !== 'props' && st.id !== 'pprop') return;
  for (const it of plan.items) {
    if (!it.kind || !it.kind.startsWith('prop')) continue;
    const h = Math.sign(it.obj.scale.x), tag = tagSprite(handName(h), h > 0 ? '#ffc857' : '#7cc8ff');
    tag.position.set(0, 0.02 / Math.max(0.2, Math.abs(it.obj.scale.y)), 0); tag.scale.multiplyScalar(1 / Math.max(0.2, Math.abs(it.obj.scale.y))); it.obj.add(tag);
    const need = it.target.need, m = tagSprite('▲ ' + handName(need), need > 0 ? '#ffc857' : '#7cc8ff');
    m.position.copy(it.target.pos).add(new THREE.Vector3(0, 0.035, 0)); benchScene.add(m); fixings.push(m);
  }
}
function setPose(o, w) { o.position.copy(w.pos); o.quaternion.copy(w.quat); o.scale.copy(w.scale); }
function tickAnims(dt) { WB.tick(dt, camera); }

// ---------------------------------------------------------------- parts panel
function partSpec(slot, p) {
  switch (slot) {
    case 'frame': return p.type === 'wing' || p.type === 'vtol' ? `${p.span} m span · ${(p.area * 100).toFixed(0)} dm² · AR ${(p.span * p.span / p.area).toFixed(1)} · ${p.mass} g` : `${p.arms} arms · props ≤ ${p.maxProp}" · motors ${p.mounts.join('/')} · ${p.mass} g`;
    case 'motor': case 'motor2': return `${p.kv} KV · ${p.cells[0]}–${p.cells[1]}S · ${p.imax} A max · ${p.mount} · ${p.mass} g`;
    case 'prop': case 'prop2': return `${p.d}" dia · ${p.p}" pitch · ${p.b} blades · ${p.mass} g`;
    case 'esc': return `${p.cont} A ${p.ch === 4 ? '×4' : 'each'} · ${p.cells[0]}–${p.cells[1]}S · ${p.stack === 'arm' ? 'arm-mount' : p.stack}`;
    case 'fc': return p.none ? p.desc : `${p.cells[0]}–${p.cells[1]}S · ${p.stack} · ${p.mass} g · ${p.desc}`;
    case 'rx': return `${p.band} GHz · ~${p.range} km · ${p.mass} g`;
    case 'antenna': return p.desc || '';
    case 'servo': return `${p.torque} kg·cm · ${p.mass} g`;
    default: return p.mass ? `${p.mass} g${p.w ? ` · ${p.w} W` : ''}` : '';
  }
}
function fits(slot, p) {
  const f = B.frame; if (!f || slot === 'frame') return true;
  if ((slot === 'motor') && f.mounts && (S.type !== 'wing')) return f.mounts.includes(p.mount);
  if (slot === 'prop') return p.d <= f.maxProp;
  if (slot === 'prop2') return p.d <= (f.maxPusher || 99);
  if (slot === 'esc' && S.type !== 'wing' && S.type !== 'vtol') return p.ch === 1 ? true : f.arms === 4 && f.stacks.includes(p.stack);
  if (slot === 'esc') return p.ch === 1;
  if (slot === 'fc' && (S.type === 'camera' || S.type === 'fpv') && !p.none) return f.stacks.includes(p.stack) || (p.alt && f.stacks.includes(p.alt));
  return true;
}
let openSlot = null;
function renderTypes() {
  $('types').innerHTML = TYPES.map(t => `<button data-t="${t}" aria-pressed="${t === S.type}" title="${P.TYPES[t].blurb}">${P.TYPES[t].short}</button>`).join('');
}
$('types').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; setType(b.dataset.t); });
function setType(t) { if (t === S.type) return; S.type = t; openSlot = null; save(); refresh(true); frameCamera(true); }
function slotStatus(slot) {
  const steps = STEPS.filter(s => s.slot === slot);
  const bad = R.issues.some(i => i.sev === 'bad' && issueSlot(i) === slot);
  if (bad) return 'bad';
  if (steps.length && steps.every(s => isDone(s) || isSkipped(s))) return 'done';
  return R.issues.some(i => i.sev === 'warn' && issueSlot(i) === slot) ? 'warn' : '';
}
function issueSlot(i) { return { fit: 'motor', strike: 'prop', esc_volt: 'esc', esc_low: 'esc', esc_i: 'esc', fc_volt: 'fc', nofc: 'fc', novtol: 'fc', band: 'antenna', motor_i: 'motor', bat_i: 'battery', cg: 'battery', sm: 'battery', tw: 'motor', hover: 'motor', mach: 'prop', servo: 'servo' }[i.key] || ''; }
function renderSlots() {
  const c = cur(); let html = '';
  for (const slot of P.slotsFor(S.type)) {
    const p = slot === 'battery' ? B.battery : B[slot];
    const name = p ? (slot === 'battery' ? p.name : p.name) : (P.OPTIONAL.has(slot) ? 'None' : 'Pick one…');
    const mult = slot === 'motor' ? (B.frame?.arms || (S.type === 'vtol' ? 4 : 1)) : slot === 'esc' && p && p.ch === 1 ? (S.type === 'vtol' ? 5 : S.type === 'wing' ? 1 : B.frame?.arms) : slot === 'servo' ? B.frame?.servos : 1;
    const price = p ? p.price * (mult || 1) : 0;
    html += `<div class="slot" data-s="${slot}"><button class="sh" aria-expanded="${openSlot === slot}"><i class="st ${slotStatus(slot)}"></i><span><span class="sn">${P.SLOT_NAMES[slot]}${mult > 1 ? ` ×${mult}` : ''}</span><span class="sv">${name}</span></span><span class="pr">${price ? '$' + price : ''}</span></button>`;
    if (openSlot === slot) {
      if (slot === 'battery') {
        const bt = c.bat, li = bt.chem === 'liion';
        html += `<div class="bb">
          <label>Chemistry<select data-b="chem">${Object.entries(P.CHEM).map(([k, v]) => `<option value="${k}" ${k === bt.chem ? 'selected' : ''}>${v.name}</option>`).join('')}</select></label>
          <label>Cells in series<select data-b="s">${[1, 2, 3, 4, 5, 6, 8, 10, 12].map(n => `<option ${n === bt.s ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          ${li ? `<label>Cell<select data-b="cell">${P.CELLS.map(x => `<option value="${x.id}" ${x.id === bt.cell ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>
                  <label>Parallel<select data-b="p">${[1, 2, 3, 4].map(n => `<option ${n === (bt.p || 1) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`
               : `<label>Capacity mAh<select data-b="cap">${P.LIPO_CAPS.map(n => `<option ${n === bt.cap ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
                  <label>C rating<select data-b="c">${P.LIPO_C.map(n => `<option ${n === bt.c ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`}
          <label class="wide">Battery position (CG) <input type="range" min="-1" max="1" step="0.05" value="${c.batPos}" data-b="pos" aria-label="Battery position: tail to nose"><small style="display:flex;justify-content:space-between;color:var(--dim)"><span>tail</span><span>nose</span></small></label>
          <small class="wide" style="color:var(--mute);font:11.5px var(--mono)">${B.battery.name} · ${fmt(B.battery.mass)} g · ${fmt(B.battery.wh, 1)} Wh · ${fmt(B.battery.r * 1000)} mΩ · $${B.battery.price}</small></div>`;
      } else {
        html += `<div class="opts">`;
        for (const o of P.optionsFor(slot, S.type)) {
          const sel = (c.sel[slot] || (P.OPTIONAL.has(slot) ? P.optionsFor(slot, S.type)[0].id : '')) === o.id;
          html += `<button class="opt ${fits(slot, o) ? '' : 'nofit'}" data-o="${o.id}" aria-pressed="${sel}"><b>${o.name}<span>${o.price ? '$' + o.price : ''}</span></b><small>${partSpec(slot, o)}</small></button>`;
        }
        html += `</div>`;
      }
    }
    html += `</div>`;
  }
  $('slots').innerHTML = html;
}
$('slots').addEventListener('click', e => {
  const sh = e.target.closest('.sh'), opt = e.target.closest('.opt'), slot = e.target.closest('.slot')?.dataset.s;
  if (sh) { openSlot = openSlot === slot ? null : slot; renderSlots(); return; }
  if (opt) { setPart(slot, opt.dataset.o); }
});
$('slots').addEventListener('change', e => {
  const k = e.target.dataset.b; if (!k) return;
  const c = cur();
  if (k === 'pos') { c.batPos = +e.target.value; save(); refresh(false, true); return; }
  const v = e.target.value;
  if (k === 'chem') { c.bat.chem = v; if (v === 'liion') { c.bat.cell ||= '21700e'; c.bat.p ||= 1; } else { c.bat.cap ||= 1300; c.bat.c ||= 50; } }
  else c.bat[k] = k === 'cell' ? v : +v;
  save(); refresh();
});
$('slots').addEventListener('input', e => { if (e.target.dataset.b === 'pos') { cur().batPos = +e.target.value; save(); refresh(false, true); } });
function setPart(slot, id) {
  const c = cur(); if (c.sel[slot] === id) return;
  const had = STEPS.filter(s => (DEPS[s.id] || []).includes(slot) && isDone(s)).length;
  c.sel[slot] = id; save();
  if (had) toast(`Swapped the ${P.SLOT_NAMES[slot].toLowerCase()}: ${had} build step${had > 1 ? 's' : ''} must be redone.`, 'warn');
  refresh();
}

// ---------------------------------------------------------------- performance panel
function rowsHTML(rows) { return rows.map(([k, v, cls = '']) => `<div class="row"><span>${k}</span><b class="${cls}">${v}</b></div>`).join(''); }
const C = (x, good, bad, inv = false) => { if (x == null || !isFinite(x)) return ''; return inv ? (x <= good ? 'ok' : x >= bad ? 'bad' : 'warn') : (x >= good ? 'ok' : x <= bad ? 'bad' : 'warn'); };
function renderPerf() {
  const t = S.type, rows = [];
  rows.push(['All-up weight', `${fmt(R.mass * 1000)} g`], ['Parts cost', `$${fmt(R.price)}${S.repairs ? ` <span style="color:var(--dim)">+ $${S.repairs} repairs</span>` : ''}`]);
  if (t === 'camera' || t === 'fpv' || t === 'vtol') {
    rows.push(['Thrust / weight', fmt(R.tw, 2), C(R.tw, t === 'fpv' ? 5 : 2, t === 'fpv' ? 3 : 1.5)],
      ['Max thrust / motor', `${fmt(R.maxThrustG)} g`], ['Hover throttle', `${fmt(R.hoverU * 100)} %`, C(R.hoverU, 0.55, 0.72, true)],
      ['Hover current', `${fmt(R.hoverI, 1)} A`], ['Efficiency at hover', `${fmt(R.gPerW, 2)} g/W`],
      ['Full-throttle current', `${fmt(R.iMaxMotor, 1)}×${B.frame.arms} = ${fmt(R.iMaxTotal)} A`, R.iMaxMotor > (B.motor?.imax || 99) || R.iMaxMotor > (B.esc?.cont || 99) ? 'bad' : ''],
      ['Battery load', `${fmt(R.batC)}C of ${B.battery.chem === 'liion' ? fmt(B.battery.imax / B.battery.ah) : B.battery.c}C`, R.iMaxTotal > B.battery.imax ? 'warn' : ''],
      ['Prop tip speed', `Mach ${fmt(R.tipMach, 2)}`, R.tipMach > 0.8 ? 'warn' : '']);
    if (t !== 'vtol') rows.push(['Hover time', mmss(R.hoverTime)], [t === 'fpv' ? 'Mixed freestyle' : 'Mixed flying', mmss(R.mixedTime), C(R.mixedTime, t === 'fpv' ? 240 : 900, t === 'fpv' ? 150 : 480)], ['Top speed', `${fmt(R.vmax * 3.6)} km/h`], ['CG offset', `${fmt(R.cgOff * 1000)} mm`, C(R.cgPct, 0.08, 0.25, true)]);
  }
  if (t === 'wing' || t === 'vtol') {
    rows.push(['Stall speed', `${fmt(R.vs, 1)} m/s`, C(R.vs, 11, 14, true)], ['Wing loading', `${fmt(R.wingLoad, 1)} g/dm²`], ['Static thrust', `${fmt(R.twWing * 100)} % of weight`, C(R.twWing, 0.45, 0.25)],
      ['Cruise', R.vCruise ? `${fmt(R.vCruise, 1)} m/s · ${fmt(R.cruiseNow ? R.cruiseNow.itot * R.cruiseNow.vb : null)} W` : '—'], ['Top speed', `${fmt(R.vmaxWing * 3.6)} km/h`],
      [t === 'vtol' ? 'Mission time' : 'Endurance', mmss(t === 'vtol' ? R.vtolMission : R.cruiseTime)], ['Range (still air)', `${fmt((R.range || 0) / 1000, 1)} km`],
      ['Static margin', `${fmt(R.sm * 100)} % MAC`, R.sm < 0 ? 'bad' : R.sm < 0.05 || R.sm > 0.25 ? 'warn' : 'ok']);
  }
  if (R.radio) rows.push(['Radio range', `${fmt(R.radio, 1)} km`, R.radio < 0.5 ? 'warn' : '']);
  $('perfB').innerHTML = rowsHTML(rows);
  const iss = R.issues.length ? R.issues.map(i => `<div class="iss ${i.sev}">${i.text}${i.fix ? `<i>→ ${i.fix}</i>` : ''}</div>`).join('') : '<div class="iss info">No problems found. Build it and test-fly it.</div>';
  $('issues').innerHTML = iss;
  // mission
  const M = MISSIONS.find(m => m.id === S.mission);
  if (M && M.id !== 'free') {
    const okType = !M.types || M.types.includes(S.type);
    const cks = okType ? M.checks(R, B) : [{ ok: false, text: `Build a ${M.types.map(x => P.TYPES[x].short).join(' or ')}` }];
    $('mbox').innerHTML = `<div class="sec">Mission · ${M.name}</div><div class="note" style="margin:0 0 4px">${M.brief}</div>${cks.map(c => `<div class="mc ${c.ok ? 'ok' : 'no'}"><b>${c.ok ? '✓' : '✗'}</b>${c.text}</div>`).join('')}`;
  } else $('mbox').innerHTML = '';
  drawChart();
}
function drawChart() {
  const cv = $('chart'), c = cv.getContext('2d'), W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  const pad = { l: 46, r: 12, t: 12, b: 34 };
  const axes = (xl, yl) => { c.strokeStyle = 'rgba(255,255,255,.14)'; c.lineWidth = 1; c.beginPath(); c.moveTo(pad.l, pad.t); c.lineTo(pad.l, H - pad.b); c.lineTo(W - pad.r, H - pad.b); c.stroke(); c.fillStyle = '#8b97a3'; c.font = '20px JetBrains Mono, monospace'; c.fillText(xl, pad.l, H - 6); c.save(); c.translate(14, H - pad.b); c.rotate(-Math.PI / 2); c.fillText(yl, 0, 0); c.restore(); };
  if ((S.type === 'camera' || S.type === 'fpv') && R.sweep) {
    $('chartT').textContent = 'Flight time vs battery capacity';
    const pts = R.sweep.filter(p => p.t > 0); if (!pts.length) { $('chartN').textContent = 'Too heavy to hover with any capacity of this pack type.'; return; }
    const xmin = Math.log(pts[0].cap), xmax = Math.log(pts[pts.length - 1].cap), ymax = Math.max(...pts.map(p => p.t)) * 1.15;
    const X = cap => pad.l + (Math.log(cap) - xmin) / (xmax - xmin || 1) * (W - pad.l - pad.r), Y = t => H - pad.b - t / ymax * (H - pad.t - pad.b);
    axes('capacity (mAh, log)', 'min');
    c.strokeStyle = '#2fd0c0'; c.lineWidth = 3; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(X(p.cap), Y(p.t)) : c.moveTo(X(p.cap), Y(p.t))); c.stroke();
    const best = pts.reduce((a, p) => p.t > a.t ? p : a, pts[0]);
    c.fillStyle = '#5be39a'; c.beginPath(); c.arc(X(best.cap), Y(best.t), 7, 0, 7); c.fill();
    const now = R.sweep.find(p => p.cur) || { cap: B.battery.cap, t: R.mixedTime };
    if (now && now.t > 0) { c.fillStyle = '#ffc857'; c.beginPath(); c.arc(X(now.cap), Y(now.t), 7, 0, 7); c.fill(); }
    c.fillStyle = '#8b97a3'; c.font = '18px JetBrains Mono, monospace';
    for (let m = 0; m <= ymax / 60; m += ymax / 60 > 12 ? 5 : 2) { c.fillText(String(m), pad.l - 30, Y(m * 60) + 6); }
    $('chartN').innerHTML = `<span style="color:#5be39a">●</span> best ${best.cap} mAh → ${mmss(best.t)} · <span style="color:#ffc857">●</span> yours ${mmss(now.t)}. Bigger packs add weight, which needs more thrust and more current — past the peak, extra capacity flies <i>less</i>.`;
  } else if (R.drag && R.thrust && R.vs) {
    $('chartT').textContent = 'Electrical power vs airspeed';
    const pts = [];
    for (let V = R.vs * 0.95; V < (R.vmaxWing || R.vs * 3) * 1.05; V += 0.4) {
      const D = R.drag(V); let lo = 0, hi = 1; if (R.thrust(1, V).T < D) break;
      for (let i = 0; i < 18; i++) { const u = (lo + hi) / 2; if (R.thrust(u, V).T < D) lo = u; else hi = u; }
      const s = R.thrust(hi, V); pts.push({ V, P: s.itot * s.vb });
    }
    if (pts.length < 2) { $('chartN').textContent = 'Not enough thrust to hold level flight.'; return; }
    const xmin = R.vs * 0.9, xmax = pts[pts.length - 1].V * 1.05, ymax = Math.max(...pts.map(p => p.P)) * 1.1;
    const X = v => pad.l + (v - xmin) / (xmax - xmin) * (W - pad.l - pad.r), Y = p => H - pad.b - p / ymax * (H - pad.t - pad.b);
    axes('airspeed (m/s)', 'W');
    c.fillStyle = 'rgba(255,93,108,.12)'; c.fillRect(pad.l, pad.t, X(R.vs) - pad.l, H - pad.t - pad.b);
    c.strokeStyle = '#2fd0c0'; c.lineWidth = 3; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(X(p.V), Y(p.P)) : c.moveTo(X(p.V), Y(p.P))); c.stroke();
    const br = pts.reduce((a, p) => p.P / p.V < a.P / a.V ? p : a, pts[0]), be = pts.reduce((a, p) => p.P < a.P ? p : a, pts[0]);
    c.setLineDash([6, 6]); c.strokeStyle = 'rgba(255,200,87,.6)'; c.beginPath(); c.moveTo(X(xmin), Y(br.P / br.V * xmin)); c.lineTo(X(br.V * 1.6), Y(br.P / br.V * br.V * 1.6)); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#5be39a'; c.beginPath(); c.arc(X(be.V), Y(be.P), 7, 0, 7); c.fill(); c.fillStyle = '#ffc857'; c.beginPath(); c.arc(X(br.V), Y(br.P), 7, 0, 7); c.fill();
    c.fillStyle = '#8b97a3'; c.font = '18px JetBrains Mono, monospace'; for (let v = Math.ceil(xmin / 5) * 5; v < xmax; v += 5) c.fillText(String(v), X(v) - 8, H - pad.b + 20);
    c.fillText(fmt(ymax / 1.1), pad.l - 40, pad.t + 14);
    $('chartN').innerHTML = `Red: below stall (${fmt(R.vs, 1)} m/s). <span style="color:#5be39a">●</span> longest endurance ${fmt(be.V, 1)} m/s · <span style="color:#ffc857">●</span> longest range ${fmt(br.V, 1)} m/s (tangent from the origin). Slower is induced drag, faster is parasite drag.`;
  } else { $('chartT').textContent = 'Chart'; $('chartN').textContent = 'Pick motor, prop, ESC and battery to see the curve.'; }
}

// ---------------------------------------------------------------- build steps UI & tools
const TOOL_ICON = { hex15: 'M12 3v12M9 15h6l-1 6h-4z', hex20: 'M12 3v12M9 15h6l-1 6h-4z', hex25: 'M12 3v12M9 15h6l-1 6h-4z', phillips: 'M12 3v12M10 15h4l1 6h-6zM11 3h2', iron: 'M5 19l8-8M13 11l5-5 1 1-5 5M3 21l2-2', propwrench: 'M12 4v9M6 13h12M10 4h4v3h-4z', zipties: 'M4 18c6-12 10-12 16 0M4 18h3', strap: 'M4 8h16v8H4zM10 8v8', glue: 'M4 8h10l3 3h4M7 8v9h4V8', pliers: 'M8 3l2 8-4 10M16 3l-2 8 4 10M10 11h4', threadlock: 'M9 8h6v12H9zM11 4h2v4h-2z', smoke: 'M12 3a5 5 0 0 1 3 9v3H9v-3a5 5 0 0 1 3-9zM9 18h6M10 21h4', hands: 'M7 12V6a1 1 0 0 1 2 0v5M9 11V4a1 1 0 0 1 2 0v7M11 11V5a1 1 0 0 1 2 0v6M13 11V7a1 1 0 0 1 2 0v7c0 4-2 7-5 7s-4-2-5-4l-2-4a1 1 0 0 1 2-1l2 2' };
function renderTools() {
  $('tools').innerHTML = P.TOOLS.map(t => `<button data-t="${t.id}" aria-pressed="${S.tool === t.id}" title="${t.name} (${t.key}): ${t.desc}"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${TOOL_ICON[t.id]}"/></svg><span>${t.name}</span><kbd>${t.key}</kbd></button>`).join('');
}
$('tools').addEventListener('click', e => { const b = e.target.closest('button'); if (b) pickTool(b.dataset.t); });
function pickTool(id) { S.tool = S.tool === id ? null : id; renderTools(); if (S.tool) sfx('snap'); }
let hintShown = {};
function renderStep() {
  const st = currentStep(), n = STEPS.length, i = st ? STEPS.indexOf(st) : n;
  const dots = STEPS.map(s => `<i class="${isDone(s) ? 'd' : isSkipped(s) ? 's' : s === st ? 'c' : ''}" title="${s.text}"></i>`).join('');
  let html;
  const missing = P.slotsFor(S.type).filter(k => !P.OPTIONAL.has(k) && !B[k] && k !== 'battery');
  if (!B.frame) html = `<span class="k">Start</span><span class="t">Pick a frame in the parts list</span>`;
  else if (!st) html = `<span class="k">Build complete · ${n} steps${cur().mistakes ? ` · ${cur().mistakes} wrong tools` : ''}</span><span class="t">Ready for a test flight</span><span class="h">${R.ok ? 'Every check passes on paper. Now see if it flies.' : 'Some checks fail — it may not survive. You can still try.'}</span><div class="acts"><button id="goFly" class="on">Test flight ▸</button></div>`;
  else {
    const part = B[st.slot] || (st.slot === 'battery' ? B.battery : null);
    const lab = WB.s && WB.s.st === st ? WB.label() : null;
    const need = lab && lab.tool ? P.TOOL[lab.tool] : null;
    const how = !lab ? '' : lab.k === 'place' ? 'Drag it from the mat onto the glowing ghost — it snaps when it lines up.' : lab.k === 'rail' ? 'Drag the battery onto the dashed rail; slide it fore and aft to set the balance.' : lab.k === 'wire' ? 'Drag the yellow wire end onto the glowing pad.' : 'Pick up the right tool, then press and hold on the glowing ring. Keep holding to work through all of them.';
    const sub = lab ? `<b>${lab.text}</b> · ${lab.d}/${lab.n}. ` : '';
    const hint = hintShown[st.id] ? `<span class="h hint">${sub}${need ? `Use the ${need.name.toLowerCase()} — ` : ''}${st.hint}</span>` : `<span class="h">${part ? '' : `Pick the ${P.SLOT_NAMES[st.slot].toLowerCase()} first. `}${sub}${how}${st.opt ? ' Optional.' : ''}</span>`;
    html = `<span class="k">Step ${i + 1} of ${n}${st.opt ? ' · optional' : ''}</span><span class="t">${st.text}</span>${hint}<div class="acts">${st.opt ? '<button id="skipBtn" title="Skip (S)">Skip</button>' : ''}<button id="hintBtn">Hint</button><button id="useBtn" class="on" title="Do the next action for me (Enter)">Do it ⏎</button></div>`;
  }
  $('step').innerHTML = html + `<div class="dots">${dots}</div>`;
  $('goFly') && ($('goFly').onclick = startFlight);
  $('skipBtn') && ($('skipBtn').onclick = skipStep);
  $('hintBtn') && ($('hintBtn').onclick = () => { hintShown[st.id] = true; renderStep(); });
  $('useBtn') && ($('useBtn').onclick = useTool);
  $('flyBtn').classList.toggle('on', built());
}
const WRONG = {
  screw_iron: 'You can\'t solder a screw in.', iron_screw: 'A hex driver won\'t make an electrical joint — that wire needs solder.',
  hexsize: (a, b) => `The ${P.TOOL[a].name} key ${a < b ? 'spins in the socket and starts rounding it' : 'won\'t fit into the socket'} — wrong size.`,
};
function wrongToolMsg(have, need) {
  const hex = x => x && x.startsWith('hex');
  if (hex(have) && hex(need)) return WRONG.hexsize(have, need);
  if (have === 'iron' && (hex(need) || need === 'phillips')) return WRONG.screw_iron;
  if ((hex(have) || have === 'phillips') && need === 'iron') return WRONG.iron_screw;
  if (have === 'glue' && need !== 'glue') return 'Glue on electronics or carbon is a mess you\'ll regret — not this one.';
  if (have === 'zipties' && hex(need)) return 'Zip ties won\'t hold a motor at 30 000 rpm. It needs its screws.';
  if (have === 'hands' && need !== 'hands') return 'Fingers won\'t do this one.';
  return `The ${P.TOOL[have].name.toLowerCase()} isn't the tool for this step.`;
}
function fitBlock(st) {
  if (st.fit === 'mount' && B.frame.mounts && B.motor && !B.frame.mounts.includes(B.motor.mount)) return `The motor's ${B.motor.mount} mm holes don't line up with the arm's ${B.frame.mounts.join(' / ')} mm pattern. Pick a different motor.`;
  if (st.fit === 'stack' && (S.type === 'camera' || S.type === 'fpv')) {
    const part = st.slot === 'esc' ? B.esc : B.fc;
    if (part && part.stack && part.stack !== 'arm' && part.stack !== 'velcro' && !B.frame.stacks.includes(part.stack) && !(part.alt && B.frame.stacks.includes(part.alt))) return `The ${part.stack} board doesn't fit the frame's ${B.frame.stacks.join(' / ')} stack holes.`;
    if (st.slot === 'esc' && B.esc && B.esc.ch === 4 && B.frame.arms !== 4) return `A 4-in-1 ESC has four outputs; this frame has ${B.frame.arms} motors.`;
  }
  if (st.slot === 'esc' && (S.type === 'wing' || S.type === 'vtol') && B.esc && B.esc.ch === 4) return 'A 4-in-1 stack ESC has nowhere to go in a plane — use single ESCs.';
  if (st.id === 'props' && B.prop && B.prop.d > B.frame.maxProp) return null;   // it fits on the shaft; the strike happens at spin-up
  return null;
}
// Enter / the step card's button: do the next physical action for me (still needs the right tool in hand)
function useTool() {
  if (mode !== 'build') return;
  const st = currentStep(); if (!st) return;
  const part = st.slot === 'battery' ? B.battery : B[st.slot];
  if (!part && !['smoke', 'tl'].includes(st.id)) { toast(`Pick the ${P.SLOT_NAMES[st.slot].toLowerCase()} first.`, 'warn'); openSlot = st.slot; renderSlots(); return; }
  const block = fitBlock(st); if (block) { sfx('bad'); toast(block, 'bad'); return; }
  WB.auto();
}
function wrongTool(have, need) {
  const st = currentStep();
  cur().mistakes++; save(); sfx('bad');
  toast(wrongToolMsg(have, need), 'bad');
  if (st && cur().mistakes % 2 === 0) hintShown[st.id] = true;
  renderStep();
}
function complete(st, quality) {
  const c = cur();
  if (st.id === 'smoke') {
    const bridged = Object.entries(c.solder).filter(([, q]) => q === 'bridge').map(([k]) => k);
    if (bridged.length) {
      sfx('bad');
      bridged.forEach(k => { delete c.done[k]; delete c.solder[k]; });
      save(); toast('The smoke stopper bulb lit up bright: there\'s a short! A solder bridge — redo that joint. (Without the stopper that would have been a dead ESC.)', 'bad');
      refresh(); return;
    }
    toast('The bulb flickered and went dark: no shorts. Safe to power up.', 'ok');
  }
  if (st.skill) c.solder[st.id] = quality;
  if (st.id === 'tl') c.threadlock = true;
  c.done[st.id] = sig(st.id); save();
  sfx('ok');
  const nxt = currentStep();
  if (!built() && nxt) toast(`Done: ${st.text.toLowerCase()}. Next: ${nxt.text.toLowerCase()}.`, quality === 'good' ? 'ok' : 'warn');
  refresh();
  if (built()) { S.tool = null; renderTools(); sfx('ok'); toast('Build complete! Take it to the field.', 'ok'); }
}
function skipStep() {
  const st = currentStep(); if (!st || !st.opt) return;
  cur().skipped[st.id] = sig(st.id); if (st.id === 'tl') cur().threadlock = false; save();
  toast(st.id === 'tl' ? 'Skipped threadlocker. Vibration may back the motor screws out.' : 'Skipped the smoke stopper. Fingers crossed on that first plug-in.', 'warn');
  refresh();
}
function autoAssemble() {
  const c = cur(); let n = 0;
  for (const st of STEPS) if (!isDone(st) && !isSkipped(st)) {
    if (fitBlock(st)) { toast(fitBlock(st), 'bad'); break; }
    if (!B[st.slot] && st.slot !== 'battery' && !['smoke', 'tl'].includes(st.id)) { toast(`Pick the ${P.SLOT_NAMES[st.slot].toLowerCase()} first.`, 'warn'); break; }
    c.done[st.id] = sig(st.id); if (st.skill) c.solder[st.id] = 'good'; if (st.id === 'tl') c.threadlock = true; n++;
  }
  if (built()) { S.tool = null; renderTools(); }
  WB.end(); save(); refresh(); if (n) { sfx('ok'); toast(`Assembled ${n} step${n > 1 ? 's' : ''} with the right tools.`, 'ok'); }
}
// smoke puff particles
const puffs = [];
const puffMat = new THREE.SpriteMaterial({ color: 0xdddddd, transparent: true, opacity: 0.5, depthWrite: false });
function puff(pos, n = 10, color) {
  for (let i = 0; i < n; i++) { const s = new THREE.Sprite(puffMat.clone()); if (color) s.material.color.set(color); s.position.copy(pos); s.scale.setScalar(0.01); s.userData = { v: new THREE.Vector3((Math.random() - 0.5) * 0.05, 0.08 + Math.random() * 0.05, (Math.random() - 0.5) * 0.05), t: 0, d: 1.2 + Math.random() }; scene.add(s); puffs.push(s); }
}
function tickPuffs(dt) {
  for (const s of puffs) { const u = s.userData; u.t += dt; s.position.addScaledVector(u.v, dt); s.scale.setScalar(0.01 + u.t * 0.05 * (u.big || 1)); s.material.opacity = 0.5 * (1 - u.t / u.d); }
  for (let i = puffs.length - 1; i >= 0; i--) if (puffs[i].userData.t > puffs[i].userData.d) { puffs[i].parent && puffs[i].parent.remove(puffs[i]); puffs.splice(i, 1); }
}

// solder heat meter (skill mode): release while the joint is in the green
function solderMeter(show, v = 0, skill = false) {
  const el = $('solder');
  el.classList.toggle('show', !!(show && skill));
  if (show && skill) el.querySelector('.meter i').style.left = clamp(v * 100, 0, 100) + '%';
}


// ---------------------------------------------------------------- picking in 3D
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let downAt = null;
// The bench gets first look at every press: grabbing a part, a wire end or a screw must not orbit the camera.
addEventListener('pointerdown', e => {
  if (mode !== 'build' || e.target !== canvas || (e.pointerType === 'mouse' && e.button !== 0)) return;
  downAt = { x: e.clientX, y: e.clientY };
  if (WB.pointerDown(e, camera)) { e.stopPropagation(); e.preventDefault(); downAt = null; canvas.classList.add('grabbing'); }
}, true);
addEventListener('pointermove', e => { if (mode === 'build') WB.pointerMove(e, camera); });
addEventListener('pointerup', e => {
  if (mode !== 'build') return;
  WB.pointerUp(e); canvas.classList.remove('grabbing');
  if (!downAt || e.target !== canvas || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) { downAt = null; return; }
  downAt = null;
  ndc.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1); ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(Object.values(toolObjs).map(t => t.obj), true)[0]; if (!hit) return;
  let o = hit.object; while (o && !o.userData.tool) o = o.parent;
  if (o) pickTool(o.userData.tool);
});

// ---------------------------------------------------------------- refresh
function refresh(rebuildAll = true, light = false, animStep = null) {
  resolve();
  renderTypes(); renderSlots(); renderPerf(); renderStep(); renderTools();
  rebuild3D(animStep);
  $('xrayBtn').style.display = S.type === 'wing' || S.type === 'vtol' ? '' : 'none';
  $('xrayBtn').classList.toggle('on', S.xray);
}
let camSize = 0.5;
function frameCamera(reset) {
  const f = B.frame; const span = !f ? 0.3 : f.span ? f.span * 0.6 : f.arm * 2.6;
  camSize = Math.max(0.32, span);
  if (reset) rig.reset(true);
}

// ---------------------------------------------------------------- top bar
$('mission').innerHTML = MISSIONS.map(m => `<option value="${m.id}" ${m.id === S.mission ? 'selected' : ''}>${m.id === 'free' ? 'Free build' : 'Mission: ' + m.name}</option>`).join('');
$('mission').addEventListener('change', e => {
  S.mission = e.target.value; const M = MISSIONS.find(m => m.id === S.mission); save();
  if (M.types && !M.types.includes(S.type)) { S.type = M.types[0]; }
  refresh(); frameCamera(true);
  if (M.id !== 'free') showMsg(`<h2>${M.name}</h2><p>${M.brief}</p><p class="note">Budget $${M.budget}. The targets update live in the Performance panel.</p>`, [{ label: 'Start', primary: true }]);
  e.target.blur();
});
$('newBtn').onclick = () => showMsg(`<h2>Start over?</h2><p>Reset the ${lcName(P.TYPES[S.type].name)} to the starter parts with nothing assembled.</p>`, [{ label: 'Cancel' }, { label: 'New build', primary: true, fn: () => { S.builds[S.type] = freshBuild(S.type); S.repairs = 0; save(); refresh(); } }]);
$('autoBtn').onclick = autoAssemble;
$('xrayBtn').onclick = () => { S.xray = !S.xray; save(); refresh(); };
$('flyBtn').onclick = () => { if (!built()) { toast('Finish assembling it first — or use Auto-assemble.', 'warn'); return; } startFlight(); };
$('helpBtn').onclick = () => modal($('help'), true);
// thrust stand
const stand = mountStand($('stand'), {
  getDefaults: () => {
    const c = cur(), lift = S.type === 'vtol' ? 4 : S.type === 'wing' ? 0 : (B.frame && B.frame.arms) || 4;
    return { motor: c.sel.motor, prop: c.sel.prop, cells: B.battery && B.battery.s, hoverG: lift && R && R.mass ? R.mass * 1000 / lift : null };
  },
  onUse: (m, p) => {
    modal($('stand'), false); if (!m) return;
    const c = cur(); const same = c.sel.motor === m && c.sel.prop === p;
    setPart('motor', m); setPart('prop', p);
    toast(same ? 'That is already your motor and prop.' : 'Fitted the stand setup to your build.', same ? '' : 'ok');
  },
});
function openStand() { if (mode !== 'build') return; stand.open(); modal($('stand'), true); }
$('standBtn').onclick = openStand;
// share a build by link: #b=<base64url JSON of type, parts, battery>
const b64e = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
function shareLink() {
  const c = cur(), data = { v: 1, t: S.type, s: c.sel, b: c.bat, p: c.batPos || 0, m: S.mission !== 'free' ? S.mission : undefined };
  return location.origin + location.pathname + '#b=' + b64e(JSON.stringify(data));
}
$('shareBtn').onclick = async () => {
  const url = shareLink();
  try { await navigator.clipboard.writeText(url); toast('Link copied. Whoever opens it gets your parts list, unassembled, to build themselves.', 'ok'); }
  catch { showMsg(`<h2>Share this build</h2><p>Copy the link below.</p><input id="shareUrl" readonly value="${url.replace(/"/g, '&quot;')}" style="width:100%;font:12px var(--mono)">`, [{ label: 'Done', primary: true }]); setTimeout(() => $('shareUrl') && $('shareUrl').select(), 50); }
};
function importShared() {
  const m = location.hash.match(/[#&]b=([\w-]+)/); if (!m) return;
  let d; try { d = JSON.parse(b64d(m[1])); } catch { toast('That build link is damaged.', 'bad'); return; }
  history.replaceState(null, '', location.pathname + location.search);
  if (!d || !TYPES.includes(d.t) || typeof d.s !== 'object') return;
  const sel = {};
  for (const slot of P.slotsFor(d.t)) { if (slot === 'battery') continue; const id = d.s[slot]; if (id && P.optionsFor(slot, d.t).some(p => p.id === id)) sel[slot] = id; }
  const fresh = freshBuild(d.t), bat = { ...fresh.bat, ...(d.b && typeof d.b === 'object' ? d.b : {}) };
  const names = P.slotsFor(d.t).filter(s => sel[s]).map(s => (P.optionsFor(s, d.t).find(p => p.id === sel[s]) || {}).name).filter(Boolean);
  showMsg(`<h2>Load a shared ${lcName(P.TYPES[d.t].name)}?</h2><p>Someone sent you this parts list. It replaces your current ${lcName(P.TYPES[d.t].name)} build, unassembled, so you get to build it.</p><p class="note">${names.slice(0, 8).join(' · ')}</p>`,
    [{ label: 'Keep mine' }, { label: 'Load it', primary: true, fn: () => {
      S.type = d.t; S.builds[d.t] = { ...fresh, sel: { ...fresh.sel, ...sel }, bat, batPos: clamp(+d.p || 0, -1, 1) };
      if (d.m && MISSIONS.some(x => x.id === d.m)) { S.mission = d.m; $('mission').value = d.m; }
      save(); refresh(true); frameCamera(true); toast('Shared build loaded. Pick up a tool and put it together.', 'ok');
    } }]);
}
addEventListener('hashchange', importShared);
$('helpClose').onclick = () => modal($('help'), false);
$('benchBtn').onclick = () => endFlight();
$('camBtn').onclick = () => cycleCam();
$('failBtn').onclick = () => { if (F) F.failMotor(); };
document.querySelectorAll('.panel .col').forEach(b => b.addEventListener('click', () => { const p = b.closest('.panel'); p.classList.toggle('min'); b.textContent = p.classList.contains('min') ? '+' : '–'; }));
mountSettings($('setBtn'), { extra: [{
  html: `<div class="sec">Workshop</div><label class="chk"><input type="checkbox" id="optSkill"> Solder skill check (hold, release in the green)</label><div class="sec">Wind in the field</div><div class="seg" id="optWind"><button type="button" data-v="calm">Calm</button><button type="button" data-v="breeze">Breeze</button><button type="button" data-v="gusty">Gusty</button></div>`,
  bind: pop => {
    const sk = pop.querySelector('#optSkill'); sk.checked = S.skill; sk.onchange = () => { S.skill = sk.checked; save(); };
    const w = pop.querySelector('#optWind'); const sync = () => w.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.wind)); sync();
    w.onclick = e => { const b = e.target.closest('button'); if (b) { S.wind = b.dataset.v; save(); sync(); } };
  },
}] });

// ---------------------------------------------------------------- keyboard
const keys = new Set();
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('select,input')) return;
  if ($('help').classList.contains('show') && e.code === 'Escape') { modal($('help'), false); return; }
  if ($('stand').classList.contains('show')) { if (e.code === 'Escape' || e.code === 'KeyG') modal($('stand'), false); return; }
  if ($('msg').classList.contains('show') && mode === 'build') return;
  if (e.code === 'KeyH' && !e.repeat && mode === 'fly') { modal($('help'), !$('help').classList.contains('show')); return; }
  if (mode === 'build') {
    const t = P.TOOLS.find(x => x.key.toUpperCase() === e.key.toUpperCase());
    if (t && !e.repeat) { pickTool(t.id); return; }
    if (e.code === 'Enter') { useTool(); e.preventDefault(); }
    else if (e.code === 'KeyS') skipStep();
    else if (e.code === 'KeyX') { S.xray = !S.xray; save(); refresh(); }
    else if (e.code === 'KeyG') { if ($('stand').classList.contains('show')) modal($('stand'), false); else openStand(); }
    return;
  }
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); if (F) { if (F.armed) F.disarm(); else { F.arm(); if (F.armed) sfx('arm'); } } }
  else if (e.code === 'KeyF' && F) F.transition();
  else if (e.code === 'KeyM' && F && S.type === 'fpv') { F.acro = !F.acro; F.integ.set(0, 0, 0); toast(F.acro ? 'Acro mode: sticks command rotation rate, no self-levelling' : 'Angle mode: self-levelling', ''); }
  else if (e.code === 'KeyC') cycleCam();
  else if (e.code === 'KeyR') startFlight();
  else if (e.code === 'KeyB' || e.code === 'Escape') endFlight();
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', e => { keys.delete(e.code); });

// ---------------------------------------------------------------- the field
let field = null, F = null, mode = 'build', flyObj = null, flyProps = [], camMode = 0, fieldT = 0, goals = null, maxI = 0, maxMT = 0;
const GATES = [];
function buildField() {
  const sc = new THREE.Scene();
  const sun = new THREE.Vector3(0.45, 0.62, 0.35).normalize();
  sc.environment = makeEnvironment(renderer, { top: 0x2f62a8, horizon: 0xc9dcec, bottom: 0x4a5a32, sun, sunPower: 30, sunSize: 0.03 });
  // sky dome
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: sun } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 sun; varying vec3 vD; void main(){ float y = max(vD.y, 0.); vec3 c = mix(vec3(.78,.86,.93), vec3(.22,.45,.8), pow(y,.55)); float s = max(dot(normalize(vD), sun),0.); c += vec3(1.,.9,.7)*pow(s,400.)*4. + vec3(1.,.85,.6)*pow(s,8.)*.25; gl_FragColor = vec4(c,1.); }' }));
  sc.add(sky);
  sc.fog = new THREE.Fog(0xc9dcec, 250, 1400);
  sc.add(new THREE.HemisphereLight(0xdbe8ff, 0x4f5a2a, 0.8));
  const sl = new THREE.DirectionalLight(0xfff4e2, 2.6); sl.position.copy(sun).multiplyScalar(60); sl.castShadow = true;
  Object.assign(sl.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 200 }); sl.shadow.mapSize.set(2048, 2048); sl.shadow.bias = -0.0005; sl.shadow.normalBias = 0.05;
  sc.add(sl, sl.target);
  // grass ground with a mown strip
  const gcv = document.createElement('canvas'); gcv.width = gcv.height = 512; const g = gcv.getContext('2d');
  g.fillStyle = '#5d7a37'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 26000; i++) { const v = Math.random(); g.fillStyle = `rgba(${v < 0.5 ? '40,62,22' : '130,160,80'},${0.12 + Math.random() * 0.2})`; g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 2 + Math.random() * 4); }
  const gt = new THREE.CanvasTexture(gcv); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(300, 300); gt.colorSpace = THREE.SRGBColorSpace; gt.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ map: gt, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; sc.add(ground);
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(14, 120), new THREE.MeshStandardMaterial({ color: 0x86a457, roughness: 0.9, transparent: true, opacity: 0.55 }));
  strip.rotation.x = -Math.PI / 2; strip.position.set(0, 0.01, -30); strip.receiveShadow = true; sc.add(strip);
  const pad = model('pad'); pad.position.y = 0.006; sc.add(pad);
  // trees (deterministic)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const trees = [];
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, r = 70 + rnd() * 330; const t = model(rnd() < 0.5 ? 'tree' : 'pine');
    t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); t.scale.setScalar(1.6 + rnd() * 1.8); t.rotation.y = rnd() * 6; sc.add(t); trees.push(t.position);
  }
  // gate course (ellipse)
  GATES.length = 0;
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2; const pos = new THREE.Vector3(Math.sin(a) * 34, 0, -32 - Math.cos(a) * 22);
    const gt2 = model('gate'); gt2.position.copy(pos); const tang = new THREE.Vector3(Math.cos(a) * 34, 0, Math.sin(a) * 22).normalize();
    gt2.rotation.y = Math.atan2(tang.x, tang.z) + Math.PI / 2; sc.add(gt2);
    GATES.push({ pos: pos.clone().setY(1.0), n: new THREE.Vector3(Math.sin(gt2.rotation.y + Math.PI / 2), 0, Math.cos(gt2.rotation.y + Math.PI / 2)) });
  }
  // windsock pole
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 5, 8), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6, roughness: 0.4 })); pole.position.set(-8, 2.5, 4); sc.add(pole);
  const sock = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.6, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0xff6a2a, side: THREE.DoubleSide, roughness: 0.7 })); sock.position.set(-8, 4.85, 4); sc.add(sock);
  field = { scene: sc, sun: sl, sock, trees };
}

function startFlight() {
  if (!built()) { toast('Finish assembling it first.', 'warn'); return; }
  if (!field) buildField();
  if (flyObj) field.scene.remove(flyObj);
  // assembled drone as one group in model space
  const asm = assemble(S.type, B, cur().batPos, cur().solder, { propRev: cur().propRev });
  flyObj = new THREE.Group(); const inner = new THREE.Group(); flyObj.add(inner);
  for (const p of asm.pieces) { p.obj.position.copy(p.pos); p.obj.quaternion.copy(p.quat); p.obj.scale.copy(p.scale); inner.add(p.obj); }
  flyProps = asm.props.map(p => {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(p.obj.scale.y * (p.obj.children.length ? 1 : 1) * 0.0648 * (p.obj.userData.d || 1), 28), new THREE.MeshBasicMaterial({ color: 0xcfd8e0, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    return { p, base: p.obj.quaternion.clone(), ang: Math.random() * 6, disc };
  });
  flyProps.forEach(fp => { const pr = fp.p; const D = (pr.obj.scale.y * (pr.obj.scale.y ? 1 : 1)); fp.disc.geometry.dispose(); const rad = (B[fp.p.dir && Math.abs(fp.p.dir.y) < 0.5 && S.type === 'vtol' ? 'prop2' : 'prop'] || B.prop).d * 0.0254 / 2; fp.disc.geometry = new THREE.CircleGeometry(rad, 28); fp.disc.position.copy(pr.pos); fp.disc.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), pr.dir)); inner.add(fp.disc); });
  field.scene.add(flyObj);
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const wind = { calm: 0, breeze: 3.5, gusty: 6.5 }[S.wind], wdir = 0.7;
  const c = cur();
  F = new Flight(S.type, B, R, asm, { wind: new THREE.Vector3(Math.cos(wdir) * wind, 0, Math.sin(wdir) * wind), gust: wind * 0.35, solder: c.solder, threadlock: c.threadlock || !!c.done.tl, bridge: Object.values(c.solder).includes('bridge') && !c.done.smoke, propRev: c.propRev || [] });
  F.bottom = Math.max(0.02, F.cg.y - box.min.y);
  F.p.set(0, F.bottom, 0);
  if (S.type === 'wing') { F.p.set(0, F.bottom, 6); }
  flyObj.userData.inner = inner;
  mode = 'fly'; document.body.classList.add('fly'); scene = field.scene;
  camMode = 0; rig.reset(true); fieldT = 0; maxI = 0; maxMT = 0;
  const M = MISSIONS.find(m => m.id === S.mission);
  goals = M && M.flight && (!M.types || M.types.includes(S.type)) ? { M, hoverT: 0, airT: 0, gate: 0, lapT: 0, laps: [], failed: false, trans: 0, done: false } : null;
  $('camBtn').textContent = 'Camera: Chase';
  $('failBtn').style.display = S.type === 'wing' ? 'none' : '';
  $('keys').innerHTML = keysHelp();
  teleRO = new Readout($('fteleB'), [{ k: 'mode', label: 'Mode' }, { k: 'thr', label: 'Throttle' }, { bar: 'thr' }, { k: 'cur', label: 'Current' }, { k: 'pow', label: 'Power' }, { k: 'mah', label: 'Used' }, { bar: 'mah' }, { k: 'bt', label: 'Pack temp' }, { k: 'ft', label: 'Flight time' }, { k: 'dist', label: 'Distance' }, { k: 'link', label: 'Link' }, { k: 'wind', label: 'Wind' }]);
  $('motorsB').innerHTML = F.rotors.map((r, i) => `<div class="tb"><span>${r.lift ? 'M' + (S.type === 'vtol' ? i : i + 1) : 'Pusher'}</span><div class="bar" data-m="${i}"><i></i></div><b data-mt="${i}">—</b></div>`).join('') + `<div class="tb"><span>ESC max</span><div class="bar" id="escBar"><i></i></div><b id="escT">—</b></div>`;
  setGhostMesh();
  camHint('Space to arm · W/S throttle · A/D yaw · arrows pitch/roll · C camera');
  if (S.type === 'wing') toast('Set throttle with W, then Space to arm and hand-launch.', '');
  else if (S.type === 'vtol') toast('Space to arm, W to climb, then F to transition to wing flight.', '');
  else toast(F.altHold ? 'Space to arm, then hold W to climb (altitude hold).' : 'Space to arm, then W to raise the throttle.', '');
  setChipsNow();
}
function keysHelp() {
  const t = S.type;
  return `<kbd>Space</kbd> ${t === 'wing' ? 'arm + launch' : 'arm'} · <kbd>W</kbd><kbd>S</kbd> ${t === 'wing' ? 'throttle' : F && F.altHold ? 'climb' : 'throttle'} · <kbd>A</kbd><kbd>D</kbd> yaw · <kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> pitch/roll${t === 'vtol' ? ' · <kbd>F</kbd> transition' : ''}${t === 'fpv' ? ' · <kbd>M</kbd> acro' : ''}<br><kbd>C</kbd> camera · <kbd>R</kbd> reset · <kbd>B</kbd> bench · drag to look`;
}
let teleRO = null;
function endFlight() {
  if (mode !== 'fly') return;
  mode = 'build'; document.body.classList.remove('fly'); scene = benchScene; F = null; setHum(false);
  $('osd').classList.remove('on'); $('fpvfx').classList.remove('on');
  rig.reset(true); refresh();
}
function cycleCam() {
  if (mode !== 'fly') return;
  const hasFpv = B.camera && (B.camera.fpv || B.camera.id === 'c_action');
  const list = ['Chase', ...(hasFpv ? ['FPV'] : []), 'Ground'];
  camMode = (camMode + 1) % list.length; rig.reset(true); rig.clearZoom();
  $('camBtn').textContent = 'Camera: ' + list[camMode];
  camName = list[camMode];
}
let camName = 'Chase';

// sticks from keyboard (smoothed), touch (synthesised keys) and gamepads
const stk = { thr: 0, thr01: 0, yaw: 0, pitch: 0, roll: 0, thrRate: 0 };
function readSticks(dt) {
  const k = c => keys.has(c) ? 1 : 0, ramp = (cur, tgt, rate) => cur + clamp(tgt - cur, -rate * dt, rate * dt);
  const pad = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p && p.axes.length >= 4) : null;
  const alt = F && F.altHold && !F.acro;
  if (pad) {
    const dz = x => Math.abs(x) < 0.06 ? 0 : x;
    stk.yaw = dz(pad.axes[0]); stk.roll = dz(pad.axes[2]); stk.pitch = -dz(pad.axes[3]);
    stk.thr = -dz(pad.axes[1]); stk.thr01 = clamp((-pad.axes[1] + 1) / 2, 0, 1); stk.thrRate = -dz(pad.axes[1]);
    return stk;
  }
  const up = k('KeyW'), dn = k('KeyS');
  stk.thr = ramp(stk.thr, up - dn, 4);
  stk.thrRate = up - dn;
  stk.thr01 = clamp(stk.thr01 + (up - dn) * dt * 0.55, 0, 1);
  stk.yaw = ramp(stk.yaw, k('KeyD') - k('KeyA'), 5);
  stk.pitch = ramp(stk.pitch, k('ArrowUp') - k('ArrowDown'), 4);
  stk.roll = ramp(stk.roll, k('ArrowRight') - k('ArrowLeft'), 4);
  if (!alt && F && !F.armed) stk.thr01 = Math.min(stk.thr01, 0.15);
  return stk;
}

function flightTick(dt) {
  if (!F) return;
  const st = readSticks(dt);
  const n = Math.ceil(dt / (1 / 300)), h = dt / n;
  for (let i = 0; i < n; i++) F.step(h, st);
  fieldT += dt;
  const T = F.telem;
  maxI = Math.max(maxI, T.I); maxMT = Math.max(maxMT, T.mT);
  // pose the model: body origin = CG
  const inner = flyObj.userData.inner;
  inner.position.copy(F.cg).negate();
  flyObj.position.copy(F.p); flyObj.quaternion.copy(F.q);
  // spin props
  flyProps.forEach((fp, i) => {
    const r = F.rotors[i]; if (!r) return;
    fp.ang += (r.rpm / 60) * Math.PI * 2 * dt * fp.p.spin * 0.18;   // strobed so the eye can follow
    const fast = r.rpm > 2500;
    fp.p.obj.quaternion.copy(fp.base).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), fast ? fp.ang * 0.3 : fp.ang));
    fp.disc.material.opacity = fast ? 0.18 : 0; fp.p.obj.visible = !r.dead || true;
    if (r.dead && !fp.smoked) { fp.smoked = true; const w = fp.p.obj.getWorldPosition(new THREE.Vector3()); puff(w, 14, 0x555555); puffs.slice(-14).forEach(s => s.userData.big = 6); }
  });
  // shadows follow the drone
  field.sun.target.position.copy(F.p); field.sun.position.copy(F.p).add(new THREE.Vector3(27, 37, 21));
  field.sock.rotation.set(0, 0, 0); field.sock.lookAt(field.sock.position.clone().add(F.wind.clone().add(F.gust).setY(-0.3 * (1 + 1 / (1 + F.wind.length())))));
  field.sock.rotateX(Math.PI / 2);
  // hum
  const avgRpm = F.rotors.reduce((s, r) => s + r.rpm, 0) / F.rotors.length;
  setHum(F.armed, avgRpm, T.thr || T.push);
  // goals
  if (goals && (!goals.done || goals.M.flight.gates)) { trackGoals(dt, T); tickGhost(); }
  if (F.crashed && !F._reported) { F._reported = true; sfx('boom'); puff(F.p.clone(), 20, 0x777777); setTimeout(crashReport, 900); }
  hudFlight(T);
}
function trackGoals(dt, T) {
  const g = goals, M = g.M.flight;
  const air = !F.landed && T.alt > 0.6;
  if (air) g.airT += dt;
  if (M.hover) { if (air && T.spd < 1.5) g.hoverT += dt; }
  if (M.failAt && air && g.airT > M.failAt && !g.failed) { g.failed = true; F.failMotor(); }
  if (M.gates) {
    const G = GATES[g.gate % GATES.length], d = F.p.clone().sub(G.pos);
    if (air) g.lapT += dt;
    recordGhost(g);
    const prev = g.prevD ?? d.dot(G.n); const now = d.dot(G.n);
    if (Math.sign(prev) !== Math.sign(now) && Math.hypot(d.x, d.z) < 1.2 && Math.abs(d.y) < 1.0) { g.gate++; sfx('snap'); if (g.gate % GATES.length === 0) { lapDone(g); g.laps.push(g.lapT); g.lapT = 0; g.rec = []; g.recT = 0; sfx('ok'); } g.prevD = null; }
    else g.prevD = now;
    $('lap').textContent = `Gate ${g.gate % GATES.length + 1}/6 · lap ${fmt(g.lapT, 1)} s${g.laps.length ? ` · best ${fmt(Math.min(...g.laps), 2)} s` : ''}`;
  } else $('lap').textContent = M.hover ? `Hover ${fmt(Math.min(g.hoverT, M.hover), 0)} / ${M.hover} s` : M.airborne ? `Airborne ${fmt(Math.min(g.airT, M.airborne), 0)} / ${M.airborne} s` : M.transition ? `Transitions: ${F.mode}` : '';
  if (M.transition && F.mode === 'FW') g.trans = 1; if (M.transition && g.trans === 1 && F.mode === 'Q') g.trans = 2;
  const landedOk = F.landed && !F.crashed && F.armed === false || (F.landed && !F.crashed && T.thr < 0.2);
  let ok = false;
  if (M.hover && g.hoverT >= M.hover) ok = M.pad ? F.landed && !F.crashed && Math.hypot(F.p.x, F.p.z) < 1.2 : true;
  if (M.airborne && g.airT >= M.airborne && !F.crashed && (F.landed || !M.pad)) ok = true;
  if (M.gates && g.laps.length) ok = true;
  if (M.transition && g.trans === 2 && F.landed && !F.crashed) ok = true;
  if (M.failAt && (!g.failed || g.airT < M.airborne)) ok = false;
  if (ok && !F.crashed && !g.done) {
    g.done = true; sfx('ok');
    const cks = g.M.checks(R, B), pass = cks.every(c => c.ok);
    showMsg(`<h2>${pass ? 'Mission complete' : 'Flight goal done'}</h2><p>${g.M.name}: ${pass ? 'every design target met and the flight test passed.' : 'the flight test passed, but some design targets are still red:'}</p>${cks.map(c => `<div class="mc ${c.ok ? 'ok' : 'no'}"><b>${c.ok ? '✓' : '✗'}</b>${c.text}</div>`).join('')}${g.laps.length ? `<p>Best lap ${fmt(Math.min(...g.laps), 2)} s.</p>` : ''}`, [{ label: 'Keep flying' }, { label: 'Back to bench', primary: true, fn: endFlight }]);
  }
}
// ---------------------------------------------------------------- ghost of your best lap (race missions)
const GHOST_DT = 0.05;
function recordGhost(g) {
  if (!flyObj || g.lapT <= 0) return;
  g.rec ||= []; g.recT ||= 0;
  while (g.recT <= g.lapT + 1e-6) {
    const p = flyObj.position, q = flyObj.quaternion;
    g.rec.push(...[p.x, p.y, p.z, q.x, q.y, q.z, q.w].map(v => Math.round(v * 1000) / 1000));
    g.recT += GHOST_DT;
  }
}
function lapDone(g) {
  const key = g.M.id, best = S.ghosts[key];
  if (best && best.lap <= g.lapT) return;
  if (!g.rec || g.rec.length < 7 * 20) return;
  S.ghosts[key] = { lap: Math.round(g.lapT * 100) / 100, f: g.rec, by: `${B.motor ? B.motor.name : ''} · ${B.prop ? B.prop.name : ''} · ${B.battery ? B.battery.label || B.battery.name : ''}` };
  save();
  toast(best ? `New best lap: ${fmt(g.lapT, 2)} s (was ${fmt(best.lap, 2)} s). Your ghost just got faster.` : `Lap ${fmt(g.lapT, 2)} s. Your ghost will race you from now on.`, 'ok');
  setGhostMesh();
}
let ghostObj = null;
const ghostFlyMat = new THREE.MeshBasicMaterial({ color: 0x9db4ff, transparent: true, opacity: 0.38, depthWrite: false });
function setGhostMesh() {
  if (ghostObj && field) field.scene.remove(ghostObj);
  ghostObj = null;
  const M = goals && goals.M; if (!M || !M.flight.gates || !S.ghosts[M.id] || !flyObj) return;
  ghostObj = new THREE.Group(); ghostObj.add(flyObj.userData.inner.clone(true));
  ghostObj.traverse(o => { if (o.isMesh) { o.material = ghostFlyMat; o.castShadow = false; o.receiveShadow = false; } });
  ghostObj.visible = false; field.scene.add(ghostObj);
}
const _gq = new THREE.Quaternion(), _gq2 = new THREE.Quaternion();
function tickGhost() {
  if (!ghostObj || !goals) return;
  const gh = S.ghosts[goals.M.id]; if (!gh) return;
  const n = gh.f.length / 7, x = goals.lapT / GHOST_DT, i = Math.min(n - 1, Math.floor(x)), j = Math.min(n - 1, i + 1), k = Math.min(1, x - i), f = gh.f;
  ghostObj.visible = goals.lapT > 0 && x < n + 20;
  ghostObj.position.set(f[i * 7] + (f[j * 7] - f[i * 7]) * k, f[i * 7 + 1] + (f[j * 7 + 1] - f[i * 7 + 1]) * k, f[i * 7 + 2] + (f[j * 7 + 2] - f[i * 7 + 2]) * k);
  _gq.set(f[i * 7 + 3], f[i * 7 + 4], f[i * 7 + 5], f[i * 7 + 6]); _gq2.set(f[j * 7 + 3], f[j * 7 + 4], f[j * 7 + 5], f[j * 7 + 6]);
  ghostObj.quaternion.copy(_gq.slerp(_gq2, k));
  const gap = goals.lapT - gh.lap;
  if (x >= n && goals.lapT > 0) $('lap').textContent += ` · ghost finished ${fmt(gh.lap, 2)} s`;
  else $('lap').textContent += ` · ghost best ${fmt(gh.lap, 2)} s`;
  return gap;
}

function crashReport() {
  if (!F) return;
  const c = cur(), why = F.why || 'It came down.';
  // damage → repair steps and cost
  const dmg = [];
  const undo = (ids, cost, text) => { ids.forEach(id => delete c.done[id]); S.repairs += cost; dmg.push(`${text} ($${cost})`); };
  const pp = B.prop ? B.prop.price : 5;
  if (F.cause === 'impact' || F.cause === 'strike') undo(S.type === 'wing' ? ['pprop'] : S.type === 'vtol' ? ['props', 'pprop'] : ['props'], pp, 'Props snapped — refit a new set');
  if (F.cause === 'esc') undo(['esc', 'solder_m', 'solder_b', 'smoke'], B.esc.price * (B.esc.ch === 1 ? 2 : 1), 'Fried ESC — mount and solder a new one');
  if (F.cause === 'fc') undo(['fc', 'rx'], B.fc.price, 'Dead flight controller — replace it');
  if (F.cause === 'battery') undo(['battery', 'smoke'], B.battery.price, 'Battery destroyed — fit a new pack');
  F.rotors.filter(r => r.dead && /burned/.test(r.why)).length && undo(['motors', 'solder_m', 'props'], B.motor.price, 'Burned-out motor — replace and re-solder');
  if (F.cause === 'impact' && Math.random() < 0.35 && S.type !== 'wing') undo(['ant'], 4, 'Antenna ripped off');
  save();
  const tips = R.issues.filter(i => i.sev !== 'info').slice(0, 4).map(i => `<div class="iss ${i.sev}">${i.text}${i.fix ? `<i>→ ${i.fix}</i>` : ''}</div>`).join('');
  showMsg(`<h2>${F.cause === 'impact' ? 'Crashed' : 'Failure'}</h2><p>${why}</p>${F.events.filter(e => e.sev === 'bad' && e.text !== why).slice(-3).map(e => `<div class="iss bad">${fmt(e.t, 1)} s · ${e.text}</div>`).join('')}
    <p class="note">Flight ${mmss(fieldT)} · peak ${fmt(maxI)} A · hottest motor ${fmt(maxMT)} °C · ${fmt(F.mah)} mAh used.</p>${dmg.length ? `<div class="sec">Damage</div>${dmg.map(d => `<div class="iss warn">${d}</div>`).join('')}` : ''}${tips ? `<div class="sec">What the analysis warned about</div>${tips}` : ''}`,
    [{ label: dmg.length ? 'Repair on the bench' : 'Back to bench', primary: true, fn: endFlight }, ...(dmg.length ? [] : [{ label: 'Fly again', fn: startFlight }])]);
}

let lastEv = 0, callT = 0;
function hudFlight(T) {
  const mins = F.bat.ch.cut;
  $('bAlt').textContent = `${fmt(T.alt, 1)} m`;
  $('bSpd').textContent = `${fmt(T.spd * 3.6)} km/h`;
  const bb = $('bBat'); bb.textContent = `${fmt(T.vcell, 2)} V`; bb.className = T.vcell < mins ? 'bad' : T.vcell < mins + 0.25 ? 'warn' : '';
  const modeName = S.type === 'vtol' ? { Q: 'Q-HOVER', TRANS: 'TRANSITION', FW: 'FIXED-WING' }[F.mode] : S.type === 'wing' ? (F.hasFC ? (F.fc.baro ? 'FBW-B' : 'STABILISED') : 'MANUAL') : F.acro ? 'ACRO' : F.posHold ? 'POS HOLD' : F.altHold ? 'ALT HOLD' : F.hasFC ? 'ANGLE' : 'NO FC';
  teleRO.set('mode', modeName);
  const thr = S.type === 'wing' ? T.push : S.type === 'vtol' && F.mode === 'FW' ? T.push : T.thr;
  teleRO.set('thr', `${fmt(thr * 100)} %`); teleRO.bar('thr', thr, thr > 0.9 ? 'var(--bad)' : 'var(--accent)');
  teleRO.set('cur', `${fmt(T.I, 1)} A`, T.I > F.bat.imax ? 'bad' : ''); teleRO.set('pow', `${fmt(T.P)} W`);
  teleRO.set('mah', `${fmt(T.mah)} / ${F.bat.cap} mAh`); teleRO.bar('mah', T.mah / F.bat.cap, T.mah / F.bat.cap > 0.8 ? 'var(--bad)' : 'var(--ice)');
  teleRO.set('bt', `${fmt(T.batT)} °C`, T.batT > 60 ? 'bad' : T.batT > 45 ? 'warn' : '');
  teleRO.set('ft', mmss(fieldT)); teleRO.set('dist', `${fmt(T.dist)} m`);
  teleRO.set('link', F.failsafe ? 'FAILSAFE' : `${fmt(clamp(100 * (1 - T.dist / F.range), 0, 100))} %`, F.failsafe ? 'bad' : '');
  teleRO.set('wind', `${fmt(F.wind.length() + F.gust.length(), 1)} m/s`);
  F.rotors.forEach((r, i) => {
    const bar = document.querySelector(`[data-m="${i}"]`), b = document.querySelector(`[data-mt="${i}"]`); if (!bar) return;
    const k = clamp((r.temp - 25) / 135, 0, 1); bar.firstChild.style.width = (k * 100) + '%'; bar.firstChild.style.background = r.dead ? 'var(--bad)' : r.temp > 120 ? 'var(--bad)' : r.temp > 90 ? 'var(--warn)' : 'var(--ok)';
    b.textContent = r.dead ? 'DEAD' : `${fmt(r.temp)}°`; b.className = r.dead ? 'bad' : '';
  });
  const eT = Math.max(...F.rotors.map(r => r.escT)); $('escBar').firstChild.style.width = clamp((eT - 25) / 100, 0, 1) * 100 + '%'; $('escBar').firstChild.style.background = eT > 100 ? 'var(--bad)' : eT > 80 ? 'var(--warn)' : 'var(--ok)'; $('escT').textContent = `${fmt(eT)}°`;
  setChipsNow();
  // callouts
  const ev = F.events[F.events.length - 1];
  if (ev && F.events.length !== lastEv) { lastEv = F.events.length; const c = $('call'); c.textContent = ev.text; c.style.color = ev.sev === 'bad' ? 'var(--bad)' : ev.sev === 'ok' ? 'var(--ok)' : 'var(--warn)'; c.style.opacity = 1; callT = 4; }
  if (callT > 0) { callT -= 1 / 60; if (callT <= 0) $('call').style.opacity = 0; }
  drawMap(T);
  // FPV overlay
  const fpv = camName === 'FPV';
  $('osd').classList.toggle('on', fpv); $('fpvfx').classList.toggle('on', fpv && B.camera && B.camera.id === 'c_analog');
  if (fpv) {
    $('osdTl').textContent = `${fmt(T.vb, 1)}V  ${fmt(T.I)}A`; $('osdTr').textContent = `${fmt(T.mah)}mAh`;
    $('osdBl').textContent = `${modeName}  ${mmss(fieldT)}`; $('osdBr').textContent = `ALT ${fmt(T.alt)}  ${fmt(T.spd * 3.6)}kmh`;
    const noise = B.camera.id === 'c_analog' ? clamp(T.dist / (F.range * 0.8), 0, 1) : 0;
    $('fpvfx').style.background = `repeating-linear-gradient(0deg,rgba(255,255,255,${0.03 + noise * 0.25}) 0 1px,transparent 1px ${3 - noise}px)`;
  }
}
function setChipsNow() {
  if (!F) return;
  setChips($('chips'), [['ARMED', F.armed, 'gn'], ['ALT HOLD', F.altHold && !F.acro && (S.type !== 'wing'), 'on'], ['GPS', F.posHold, 'on'], ['ACRO', F.acro, 'am'],
    S.type === 'vtol' ? [F.mode === 'Q' ? 'HOVER' : F.mode === 'TRANS' ? 'TRANSITION' : 'WING', true, F.mode === 'TRANS' ? 'am' : 'on'] : null,
    ['STALL', F.stalled && !F.landed && S.type === 'wing', 'rd'], ['SATURATED', F.sat && F.armed && !F.landed, 'am'], ['LOW VOLT', F.lowv, 'rd'], ['FAILSAFE', F.failsafe, 'rd'], ['RTH', F.rth, 'am']]);
}
function drawMap(T) {
  const cv = $('map'), c = cv.getContext('2d'), W = cv.width, s = W / 2 / 120;
  c.fillStyle = '#0f1a12'; c.fillRect(0, 0, W, W);
  c.strokeStyle = 'rgba(255,255,255,.08)'; for (let r = 25; r <= 100; r += 25) { c.beginPath(); c.arc(W / 2, W / 2, r * s, 0, 7); c.stroke(); }
  const P2 = v => [W / 2 + v.x * s, W / 2 + v.z * s];
  c.fillStyle = '#ffc857'; c.beginPath(); c.arc(W / 2, W / 2, 6, 0, 7); c.fill();
  c.fillStyle = '#ff6a2a'; GATES.forEach((g, i) => { const [x, y] = P2(g.pos); c.globalAlpha = goals && goals.M.flight.gates && i === goals.gate % 6 ? 1 : 0.5; c.fillRect(x - 5, y - 5, 10, 10); }); c.globalAlpha = 1;
  if (F.range < 120) { c.strokeStyle = 'rgba(255,93,108,.6)'; c.beginPath(); c.arc(W / 2, W / 2, F.range * s, 0, 7); c.stroke(); }
  const [x, y] = P2(F.p), e = new THREE.Euler().setFromQuaternion(F.q, 'YXZ');
  c.save(); c.translate(clamp(x, 8, W - 8), clamp(y, 8, W - 8)); c.rotate(-e.y); c.fillStyle = '#2fd0c0'; c.beginPath(); c.moveTo(0, -12); c.lineTo(8, 9); c.lineTo(0, 4); c.lineTo(-8, 9); c.closePath(); c.fill(); c.restore();
  c.fillStyle = '#8b97a3'; c.font = '20px JetBrains Mono, monospace'; c.fillText(`wind ${fmt(F.wind.length(), 1)} m/s`, 12, W - 14);
}

// ---------------------------------------------------------------- camera
const _q = new THREE.Quaternion(), _v = new THREE.Vector3();
const camAim = new THREE.Vector3(0, 0.05, -0.05);
function updateCamera(dt) {
  if (mode === 'build') {
    const base = root.position.clone().add(new THREE.Vector3(0, Math.min(0.12, camSize * 0.15) + 0.0, -0.1));
    camAim.lerp(camFocusOn ? base.clone().lerp(camFocus, 0.6) : base, 1 - Math.exp(-dt * 3));
    const tgt = camAim;
    rig.pitchMin = -0.25; rig.pitchMax = 1.2;
    // closer and steeper while a step is being worked on, so small parts and screws read clearly
    const off = camFocusOn ? new THREE.Vector3(0, camSize * 0.8 + 0.26, camSize * 0.8 + 0.3) : new THREE.Vector3(0, camSize * 0.7 + 0.32, camSize * 1.2 + 0.72);
    rig.orbit(tgt, _q.setFromEuler(new THREE.Euler(-0.0, 0, 0)), off, dt, { minDist: 0.15 });
    camera.near = 0.01; camera.far = 40; camera.updateProjectionMatrix();
    return;
  }
  if (!F) return;
  const e = new THREE.Euler().setFromQuaternion(F.q, 'YXZ');
  const size = Math.max(0.4, camSize);
  camera.near = 0.03; camera.far = 3000; camera.updateProjectionMatrix();
  if (camName === 'FPV') {
    const A = ASM && ASM.anchors, camPos = new THREE.Vector3(...((A && A.cam) || [0, 0.03, -0.05])).sub(F.cg).applyQuaternion(F.q).add(F.p);
    const tilt = S.type === 'fpv' ? 0.45 : 0.1;
    rig.look(camPos, F.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt)), dt);
  } else if (camName === 'Ground') {
    rig.track(new THREE.Vector3(0, 1.7, 8), F.p, new THREE.Vector3(0, 1, 0), dt);
  } else {
    const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), e.y);
    const sp = F.v.length();
    rig.orbit(F.p, yawQ, new THREE.Vector3(0, size * 0.7 + 0.4 + sp * 0.03, size * 2.2 + 1.6 + sp * 0.12), dt, { up: new THREE.Vector3(0, 1, 0) });
  }
}

// ---------------------------------------------------------------- touch controls
installTouch({ sticks: [{ side: 'l', label: 'THR / YAW', x: ['KeyA', 'KeyD'], y: ['KeyW', 'KeyS'] }, { side: 'r', label: 'PITCH / ROLL', x: ['ArrowLeft', 'ArrowRight'], y: ['ArrowUp', 'ArrowDown'] }], buttons: [{ label: 'ARM', code: 'Space' }, { label: 'CAM', code: 'KeyC' }, { label: 'VTOL', code: 'KeyF' }] });

// ---------------------------------------------------------------- main loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'build') tickAnims(dt);
  else flightTick(dt);
  tickPuffs(dt);
  updateCamera(dt);
  adaptive.tick(dt); fps.tick(dt, renderer);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

(async function init() {
  loadingStep('Loading parts…', 0.05);
  await initGeometry();
  await loadAll((f, name) => loadingStep(`Loading ${name}…`, 0.05 + f * 0.9));
  buildBench();
  resolve(); frameCamera(true);
  refresh();
  loadingDone();
  camHint('Pick a tool, click the glowing part · drag to orbit · scroll to zoom');
  importShared();
  requestAnimationFrame(frame);
  window.__drone = { S, WB, skipTo: id => { const c = cur(); for (const s of STEPS) { if (s.id === id) break; c.done[s.id] = sig(s.id); if (s.skill) c.solder[s.id] = "good"; } save(); refresh(); }, toolObjs, camera, THREE, step: () => currentStep(), get R() { return R; }, get B() { return B; }, get F() { return F; }, get goals() { return goals; }, get ghostObj() { return ghostObj; }, shareLink, startFlight, autoAssemble, endFlight };
})();
