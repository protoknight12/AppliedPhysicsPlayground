// Drone Workshop — turns a parts list into 3D pieces with an assembled pose (and a tray pose on the bench),
// grouped by the build step that installs them. Anchor points come from the Blender export (models/anchors.json).
import * as THREE from 'three';
import { model, ANCHORS, batteryMesh } from './assets.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const UP = new THREE.Vector3(0, 1, 0);
const MOTOR_COL = { m1404: '#d8d8d8', m1404b: '#7c5bd6', m2207a: '#c8402f', m2207b: '#2f6fd6', m2806: '#2fa35a', m2216: '#2b2f35', m2814: '#c08a2a', m3508: '#7a1f1f', m4114: '#1f3f7a', m5010: '#555b63', m2212: '#e0472f' };
const PROP_COL = { p3018: '#ff4f9a', p5136: '#7cc8ff', p5143: '#ffc857', p7035: '#5be39a', p1045: '#f0f0f0', p1238: '#1b1d20', p1555: '#1b1d20', p0660: '#ff9f43', p0860: '#e8e8e8', p1060: '#202020' };
const FRAME_COL = { f3: '#ff4f9a', f5: '#e0472f', f7: '#5be39a', f450: '#3a7bd5', f550: '#e0472f', f680: '#c8a24a', f1000: '#8a8f98',
  w_trainer: ['#eceff1', '#e0472f'], w_flying: ['#5d6873', '#ff9f43'], w_lr: ['#e9e4d8', '#3a7bd5'], w_glider: ['#f4f4f4', '#ffc857'], v_16: ['#e6e9ec', '#5be39a'], v_24: ['#dcdfe3', '#ff6b5a'] };

function place(obj, pos, quat, scale = 1) {
  return { obj, pos: pos.clone(), quat: quat ? quat.clone() : new THREE.Quaternion(), scale: typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : scale.clone() };
}
const qAlign = (from, to) => new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
function wire(points, color = 0x151515, r = 0.0009) {
  const c = new THREE.CatmullRomCurve3(points.map(p => p.clone()));
  const m = new THREE.Mesh(new THREE.TubeGeometry(c, 16, r, 6, false), new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
  m.castShadow = true; m.userData.kind = 'wire'; m.userData.pts = points.map(p => p.clone()); return m;
}

// Returns { pieces: [{ step, obj, pos, quat, scale, tray? }], props: [prop objects with spin], info }
export function assemble(type, b, batPos = 0, solder = {}, opts = {}) {
  const rev = new Set(opts.propRev || []);
  const P = [], f = b.frame; if (!f) return { pieces: P, props: [], motors: [] };
  const A = ANCHORS[f.id] || {};
  const plane = type === 'wing' || type === 'vtol', multi = !plane;
  const add = (step, obj, pos, quat, scale) => { const p = place(obj, pos, quat, scale); p.step = step; P.push(p); return p; };
  const props = [], motors = [];
  // frame
  const fc = FRAME_COL[f.id];
  const fr = model(f.id, plane ? { foam_main: fc[0], foam_trim: fc[1] } : { alu_color: fc });
  fr.userData.frame = true;
  add('frame', fr, new THREE.Vector3());
  const ksz = m => m.size / 22;
  const motorAt = (step, m, pos, dir, i, k = 1) => {
    const mo = model('motor', { motor_bell: MOTOR_COL[m.id] || '#888' });
    const q = qAlign(UP, dir);
    add(step, mo, pos, q, ksz(m)); motors.push({ pos: pos.clone(), dir: dir.clone(), i, k: ksz(m) });
    return mo;
  };
  const propAt = (step, pr, pos, dir, spin) => {
    const name = pr.b === 3 ? 'prop3' : 'prop2', s = pr.d / (pr.b === 3 ? 5.1 : 10);
    const po = model(name, { prop: PROP_COL[pr.id] || '#7cc8ff' });
    const q = qAlign(UP, dir);
    const slot = props.filter(x => x.step === step).length, flip = rev.has(`${step}:${slot}`) ? -1 : 1;
    const sc = new THREE.Vector3(s * spin * flip, s, s);
    const p = add(step, po, pos, q, sc); p.spin = spin; p.slot = slot; p.rev = flip < 0; p.dir = dir.clone(); props.push(p);
    return p;
  };
  if (multi) {
    const ms = A.motors.map(V);
    if (b.motor) ms.forEach((p, i) => motorAt('motors', b.motor, p, UP, i));
    if (b.prop && b.motor) ms.forEach((p, i) => propAt('props', b.prop, p.clone().add(new THREE.Vector3(0, (0.0172 + 0.004) * ksz(b.motor) + 0.001, 0)), UP, (i % 2 ? 1 : -1) * (f.arms === 6 || f.arms === 8 ? (i % 2 ? 1 : -1) : 1)));
    const stack = V(A.stack);
    let stackTop = stack.y;
    if (b.esc) {
      if (b.esc.ch === 4) {
        const big = b.esc.stack === '30.5';
        const so = []; const off = big ? 0.01525 : 0.01;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const s = model('standoff'); so.push(s); add('esc', s, new THREE.Vector3(stack.x + sx * off, stack.y, stack.z + sz * off), null, new THREE.Vector3(1, 0.02, 1)); }
        add('esc', model(big ? 'esc30' : 'esc20'), new THREE.Vector3(stack.x, stack.y + 0.004, stack.z));
        stackTop = stack.y + 0.006;
      } else {
        ms.forEach((p, i) => { const e = model('esc_single'); const mid = p.clone().multiplyScalar(0.5); mid.y = p.y + 0.001; const dirA = new THREE.Vector3(p.x, 0, p.z).normalize(); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dirA); add('esc', e, mid, q, f.arm > 0.3 ? 1.25 : 1); });
      }
    }
    // motor wires to the ESC
    if (b.esc && b.motor) ms.forEach((p, i) => {
      const to = b.esc.ch === 4 ? new THREE.Vector3(stack.x + Math.sign(p.x) * 0.016, stack.y + 0.006, stack.z + Math.sign(p.z) * 0.012) : p.clone().multiplyScalar(0.68).setY(p.y + 0.004);
      const from = p.clone().setY(p.y + 0.002);
      const mid = from.clone().lerp(to, 0.5).setY(Math.max(from.y, to.y) + 0.004);
      const q = solder[`solder_m`];
      const w = wire([from, mid, to], 0x151515, 0.0008 * Math.max(1, f.arm / 0.12));
      add('solder_m', w, new THREE.Vector3());
      const blob = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 10, 8), new THREE.MeshStandardMaterial({ color: q === 'cold' ? 0x6f6a60 : 0xd6d9dc, metalness: q === 'cold' ? 0.2 : 1, roughness: q === 'cold' ? 0.9 : 0.2 }));
      blob.userData.kind = 'blob'; add('solder_m', blob, to.clone());
    });
    if (b.esc) {
      const rear = new THREE.Vector3(stack.x, stack.y + 0.006, stack.z + (f.arm > 0.2 ? 0.06 : 0.045));
      const x = model('xt60'); add('solder_b', x, rear.clone().add(new THREE.Vector3(0, 0.004, 0.02)), new THREE.Quaternion().setFromAxisAngle(UP, Math.PI));
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.018, 16), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 }));
      cap.userData.kind = 'cap';
      add('solder_b', cap, rear.clone().add(new THREE.Vector3(0.012, 0.004, 0)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    }
    if (b.fc && !b.fc.none) {
      const big = b.fc.stack !== '20x20';
      const y = (b.esc && b.esc.ch === 4 ? stackTop : stack.y) + 0.008;
      add('fc', model(big ? 'fc30' : 'fc20'), new THREE.Vector3(stack.x, y, stack.z), null, b.fc.id === 'fc_h7' ? 1.3 : 1);
    }
    if (b.rx) add('rx', model('rx'), V(A.rx));
    if (b.antenna) add('ant', model(antModel(b.antenna)), V(A.ant), null, A.scale < 0.9 ? 0.8 : 1);
    if (b.camera && b.camera.id !== 'c_none') {
      const id = b.camera.id;
      if (b.camera.fpv) add('cam', model(id === 'c_digital' ? 'cam_digital' : 'cam_analog'), V(A.cam).add(new THREE.Vector3(0, type === 'camera' ? 0.02 : -0.008, 0)), null, A.scale < 0.9 ? 0.75 : 1);
      else if (id === 'c_action') add('cam', model('cam_action'), V(A.top).add(new THREE.Vector3(0, 0.0 + (type === 'fpv' ? 0.04 : 0.0), -0.03)));
      else add('cam', model(id === 'c_mapping' ? 'cam_mapping' : 'cam_gimbal'), V(A.cam || A.stack).add(new THREE.Vector3(0, type === 'fpv' ? -0.005 : 0, 0)));
    }
    if (b.gps && b.gps.gps) add('gps', model('gps'), V(A.gps), null, type === 'fpv' ? 0.4 : 1);
    if (b.payload && b.payload.mass) { const s = Math.cbrt(b.payload.mass / 1000 / 400); add('payload', model('payload'), V(A.payload || [0, -0.1, 0]).add(new THREE.Vector3(0, -s / 2, 0)), null, s); }
    if (b.battery) {
      const bm = batteryMesh(b.battery); const d = bm.userData.dims;
      const range = f.arm * 0.45;
      if (type === 'fpv') {
        const t = V(A.top); const pos = new THREE.Vector3(t.x, t.y + d.H / 2 + 0.001, -batPos * range);
        add('battery', bm, pos, new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 2)).rail = { a: pos.clone().setZ(-range), b: pos.clone().setZ(range) };
        const st = model('strap', { strap: '#c93030' }); add('battery', st, pos.clone().add(new THREE.Vector3(0, -0.002, 0)), null, new THREE.Vector3(d.W / 0.058, d.H / 0.042 * 1.08, 0.7));
      } else {
        const t = V(A.batt || [0, -0.01, 0]); const pos = new THREE.Vector3(t.x, t.y - d.H / 2 - 0.002, -batPos * range);
        add('battery', bm, pos, new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 2)).rail = { a: pos.clone().setZ(-range), b: pos.clone().setZ(range) };
        const st = model('strap', { strap: '#c93030' }); add('battery', st, pos.clone(), null, new THREE.Vector3(d.W / 0.058, d.H / 0.042 * 1.08, 0.7));
      }
    }
  } else {
    // ---------- planes & VTOL ----------
    const vt = type === 'vtol';
    const mot = vt ? b.motor2 : b.motor, pp = vt ? b.prop2 : b.prop;
    const mpos = V(A.motor.pos), mdir = V(A.motor.dir);
    const mstep = 'pusher';
    if (mot) motorAt(mstep, mot, mpos, mdir, 0);
    if (mot && pp) propAt('pprop', pp, mpos.clone().add(mdir.clone().multiplyScalar((0.0172 + 0.006) * ksz(mot))), mdir, 1);
    if (vt && b.motor) A.lift.forEach((p, i) => motorAt('motors', b.motor, V(p), UP, i + 1));
    if (vt && b.motor && b.prop) A.lift.forEach((p, i) => propAt('props', b.prop, V(p).add(new THREE.Vector3(0, (0.0172 + 0.004) * ksz(b.motor) + 0.001, 0)), UP, i % 3 === 0 ? 1 : -1));
    if (b.servo) {
      const sc = b.servo.mass < 12 ? 0.72 : b.servo.mass > 25 ? 1.3 : 1;
      A.servos.slice(0, f.servos).forEach(p => { add('servos', model('servo'), V(p), null, sc); });
      A.servos.slice(0, f.servos).forEach(p => { const a = V(p).add(new THREE.Vector3(0, 0.03 * sc, 0)); const w = wire([a, a.clone().add(new THREE.Vector3(0, 0.004, 0.07))], 0xd8d8d8, 0.0008); add('links', w, new THREE.Vector3()); });
    }
    if (b.esc) {
      add('esc', model('esc_single'), V(A.esc), null, 1);
      if (vt) A.lift.forEach(p => add('esc', model('esc_single'), V(p).add(new THREE.Vector3(0, -0.012, p[2] > 0 ? -0.07 : 0.07)), null, 1));
      const w = wire([V(A.esc), V(A.esc).lerp(mpos, 0.5).add(new THREE.Vector3(0, 0.01, 0)), mpos], 0x151515, 0.001); add('solder_m', w, new THREE.Vector3());
      if (vt) A.lift.forEach(p => { const a = V(p).add(new THREE.Vector3(0, -0.006, p[2] > 0 ? -0.04 : 0.04)); add('solder_m', wire([a, V(p).add(new THREE.Vector3(0, -0.002, 0))], 0x151515, 0.0012), new THREE.Vector3()); });
      const x = model('xt60'); add('solder_b', x, V(A.fc).add(new THREE.Vector3(0, -0.005, -0.05)));
    }
    if (b.fc && !b.fc.none) add('fc', model('fc30'), V(A.fc), null, b.fc.id === 'fc_h7' ? 1.2 : 0.85);
    if (b.rx) add('rx', model('rx'), V(A.rx));
    if (b.antenna) add('ant', model(antModel(b.antenna)), V(A.ant));
    if (b.camera && b.camera.id !== 'c_none') {
      const id = b.camera.id;
      if (b.camera.fpv) add('cam', model(id === 'c_digital' ? 'cam_digital' : 'cam_analog'), V(A.cam));
      else add('cam', model(id === 'c_action' ? 'cam_action' : id === 'c_mapping' ? 'cam_mapping' : 'cam_gimbal'), V(A.fc).add(new THREE.Vector3(0, id === 'c_action' ? 0.04 : -0.04, -0.06)), null, 0.9);
    }
    if (b.gps && b.gps.gps) add('gps', model('gps'), V(A.gps).add(new THREE.Vector3(0, -0.09 * 0.4, 0)), null, 0.4);
    if (b.payload && b.payload.mass) { const s = Math.cbrt(b.payload.mass / 1000 / 400); add('payload', model('payload'), V(A.fc).add(new THREE.Vector3(0, -s / 2 - 0.05, 0.02)), null, s); }
    if (b.battery) {
      const bm = batteryMesh(b.battery); const d = bm.userData.dims;
      const pos = V(A.batt.a).lerp(V(A.batt.b), (1 - batPos) / 2);
      const dy = pos.y - V(A.batt.a).lerp(V(A.batt.b), (1 - batPos) / 2).y;
      add('battery', bm, pos, new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 2)).rail = { a: V(A.batt.a).setY(V(A.batt.a).y + dy), b: V(A.batt.b).setY(V(A.batt.b).y + dy) };
    }
  }
  // ground offset: lowest point of the frame at y = 0
  const lift = -(A.bottom || 0);
  return { pieces: P, props, motors, lift, anchors: A };
}
function antModel(a) { return a.id === 'a_stub' ? 'ant_stub' : a.id === 'a_div24' ? 'ant_div' : a.id === 'a_d900' ? 'ant_900' : 'ant_t'; }

// Tray layout: uninstalled pieces sit on the bench to the right of the mat, grouped by step.
export function trayPose(pieces, stepOrder) {
  const groups = new Map();
  for (const p of pieces) { if (!groups.has(p.step)) groups.set(p.step, []); groups.get(p.step).push(p); }
  let col = 0;
  const order = stepOrder.filter(s => groups.has(s));
  for (const s of order) {
    const g = groups.get(s); if (s === 'frame' || s.startsWith('solder') || s === 'links') { g.forEach(p => p.tray = null); continue; }
    const cx = 0.62 + (col % 3) * 0.17, cz = -0.12 + Math.floor(col / 3) * 0.16; col++;
    g.forEach((p, i) => {
      const n = g.length, k = n > 1 ? (i - (n - 1) / 2) * Math.min(0.045, 0.14 / n) : 0;
      const q = new THREE.Quaternion();
      if (p.dir && Math.abs(p.dir.y) < 0.5) q.setFromUnitVectors(p.dir, UP);
      p.tray = { pos: new THREE.Vector3(cx + k, 0.003, cz + (p.step === 'props' ? 0.02 * (i % 2) : 0)), quat: q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, 0.3)), scale: p.scale.clone() };
      // keep big items modest on the tray
      const sz = new THREE.Box3().setFromObject(p.obj).getSize(new THREE.Vector3()).length();
      if (sz > 0.25) p.tray.scale.multiplyScalar(0.25 / sz);
    });
  }
}
