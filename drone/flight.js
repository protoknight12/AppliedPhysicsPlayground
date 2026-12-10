// Drone Workshop — flight dynamics. One rigid body (6-DOF) with forces from every rotor (motor + prop solved
// each step against the sagging battery), multirotor drag, wing aerodynamics (lift curve with stall, induced drag,
// static margin from the CG), and the flight controller you fitted. Failures come from the same physics:
// motors and ESCs heat with I²R, packs heat and sag, cold joints drop out, loose screws back out.
import * as THREE from 'three';
import { motorPoint, ocv, RHO, G, IN } from './physics.js';

const v3 = () => new THREE.Vector3();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

function inv4(m) {   // Gauss–Jordan inverse of a 4×4 (array of rows)
  const n = 4, a = m.map((r, i) => [...r, ...[0, 1, 2, 3].map(j => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]]; const d = a[c][c] || 1e-9;
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c]; for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j]; }
  }
  return a.map(r => r.slice(n));
}

export class Flight {
  // asm: assembly result (motor positions/dirs in model space), R: static analysis, b: parts, opts: { wind, gust, solder, threadlock, cg }
  constructor(type, b, R, asm, opts = {}) {
    this.type = type; this.b = b; this.R = R; this.opts = opts;
    this.multi = type === 'camera' || type === 'fpv'; this.vtol = type === 'vtol'; this.plane = type === 'wing' || this.vtol;
    this.m = R.mass; this.events = []; this.t = 0;
    const f = b.frame;
    // CG in model space
    const A = asm.anchors;
    if (this.multi) this.cg = new THREE.Vector3(R.cg[0], (A.stack ? A.stack[1] : 0) + 0.01, -R.cg[2]);
    else this.cg = new THREE.Vector3(0, A.fc ? A.fc[1] : 0, R.cg[0]);
    // inertia (diag) — physics frame and three frame share axes up to the sign of z
    this.I = new THREE.Vector3(R.I[0], R.I[1], R.I[2]);
    if (this.plane) { const span = f.span, len = span * 0.6; this.I.set(this.m * len * len / 14, this.m * (span * span + len * len) / 16, this.m * span * span / 14); }
    this.bat = b.battery; this.soc = 1; this.batT = 25; this.mah = 0;
    this.rEsc = b.esc ? b.esc.r : 0.004;
    this.extraW = 0.7 + (b.fc && !b.fc.none ? 1 : 0) + (b.camera ? b.camera.w || 0 : 0) + (b.gps ? b.gps.w || 0 : 0);
    // rotors
    this.rotors = [];
    const mk = (mo, pr, pos, dir, spin, lift) => {
      const vref = this.bat.s * ocv(this.bat.chem, 0.9);
      const tab = []; for (let i = 0; i <= 40; i++) { const u = i / 40; tab.push(motorPoint(mo, pr, u * vref, u, this.rEsc).T); }
      const h = motorPoint(mo, pr, 0.5 * vref, 0.5, this.rEsc), kq = h.T > 0 ? h.Q / h.T : 0.02;
      const D = pr.d * IN, tau = 0.03 + 0.17 * (D / 0.38) ** 2;
      // thrust axis: up for lifters; planes always pull/push forward (a pusher's motor faces aft)
      const tdir = lift ? dir.clone().normalize() : new THREE.Vector3(0, 0, -1);
      return { mo, pr, pos: pos.clone().sub(this.cg), dir: dir.clone().normalize(), tdir, spin, lift, u: 0, cmd: 0, T: 0, I: 0, rpm: 0, temp: 25, escT: 25, dead: false, why: '', kq, tab, vref, tau, cold: false, loose: 0, wob: 0, drop: 0 };
    };
    asm.motors.forEach((m, i) => {
      const isLift = this.multi || (this.vtol && i > 0);
      const mo = this.vtol ? (i > 0 ? b.motor : b.motor2) : b.motor, pr = this.vtol ? (i > 0 ? b.prop : b.prop2) : b.prop;
      const spin = asm.props[i] ? asm.props[i].spin : (i % 2 ? 1 : -1);
      this.rotors.push(mk(mo, pr, m.pos, m.dir, spin, isLift));
    });
    // asm.props are in the same order as motors for multirotors; for planes props[0] is the pusher
    this.lift = this.rotors.filter(r => r.lift);
    this.push = this.rotors.find(r => !r.lift);
    // quality from the build
    const sq = opts.solder || {};
    if (sq.solder_m === 'cold') { const r = this.rotors[Math.floor(Math.random() * this.rotors.length)]; r.cold = true; }
    this.noThreadlock = !opts.threadlock && (this.multi || this.vtol);
    this.coldBat = sq.solder_b === 'cold';
    this.coldRx = sq.rx === 'cold';
    // controller config
    const fc = b.fc || { none: true };
    this.fc = fc; this.hasFC = !fc.none && fc.gyro;
    this.altHold = !!(fc.baro) && type !== 'fpv'; this.posHold = !!(fc.gps && b.gps && b.gps.gps);
    this.acro = false; this.mode = this.vtol ? 'Q' : this.plane ? 'FW' : 'ANGLE';
    this.buildMixer();
    // state
    this.p = new THREE.Vector3(0, 0, 0); this.v = v3(); this.q = new THREE.Quaternion(); this.w = v3();
    this.home = this.p.clone(); this.armed = false; this.crashed = false; this.landed = true; this.brown = 0; this.failsafe = false;
    this.integ = v3(); this.iz = 0; this.yawT = 0; this.thrStick = 0; this.pusherThr = 0;
    this.gust = v3(); this.wind = opts.wind || v3();
    this.range = (R.radio || 1) * 1000;
    this.bottom = opts.bottom || 0.05;       // CG height above the lowest point
    this.p.y = this.bottom;
    // wing aero
    if (this.plane) {
      const AR = f.span * f.span / f.area; this.AR = AR; this.cla = 2 * Math.PI * AR / (AR + 2); this.a0 = 0.044;
      this.astall = f.clmax / this.cla - this.a0;
      this.sm = R.sm ?? 0.1; this.vtrim = R.vCruise || (R.vs || 8) * 1.5;
      this.clTrim = 2 * R.W / (RHO * f.area * this.vtrim ** 2);
      this.k = R.k;
      this.trimDe = 0;
    }
    this.maxTilt = (type === 'fpv' ? 55 : 32) * Math.PI / 180;
  }

  buildMixer() {
    const L = this.lift.filter(r => !r.dead); this.mixRotors = L;
    if (!L.length) { this.B = null; return; }
    const A = [L.map(() => 1), L.map(r => -r.pos.z), L.map(r => r.pos.x), L.map(r => -r.spin * r.kq)];
    const AAT = [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => A[i].reduce((s, _, k) => s + A[i][k] * A[j][k], 0)));
    // regularise rows that are degenerate (e.g. a coaxial pair) so the inverse stays finite
    for (let i = 0; i < 4; i++) AAT[i][i] += 1e-6;
    const inv = inv4(AAT);
    this.B = L.map((_, k) => [0, 1, 2, 3].map(j => A.reduce((s, row, i) => s + row[k] * inv[i][j], 0)));
  }

  vbus() { return this.Vb || this.bat.s * ocv(this.bat.chem, this.soc); }
  tmax(r, V) { return r.tab[40] * (V / r.vref) ** 2; }
  uFor(r, T, V) {   // inverse thrust table at bus voltage V
    const t = T * (r.vref / Math.max(V, 1)) ** 2, tab = r.tab;
    if (t <= 0) return 0; if (t >= tab[40]) return 1;
    let i = 0; while (i < 40 && tab[i + 1] < t) i++;
    return (i + (t - tab[i]) / Math.max(1e-9, tab[i + 1] - tab[i])) / 40;
  }
  event(text, sev = 'warn') { this.events.push({ t: this.t, text, sev }); }

  arm() {
    if (this.crashed || this.armed) return;
    const R = this.R, iss = k => R.issues.find(i => i.key === k && i.sev === 'bad');
    if (iss('esc_volt')) { this.crash('Magic smoke: the ESC was over-volted at plug-in and its MOSFETs failed short.', 'esc'); return; }
    if (iss('fc_volt')) { this.crash('The flight controller\'s regulator burned out on plug-in — over its voltage rating.', 'fc'); return; }
    if (this.opts.bridge) { this.crash('A solder bridge shorted the ESC on first power-up. Pop, smoke — a smoke stopper would have caught it.', 'esc'); return; }
    if (iss('strike')) { this.crash('Prop strike on spin-up: the props are too big for the frame and shattered on the arms.', 'strike'); return; }
    this.armed = true; this.event('Armed', 'ok');
    if (this.plane && !this.vtol) {   // hand launch
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.q);
      this.pusherThr = Math.max(this.pusherThr, 0.85);
      this.v.copy(fwd.multiplyScalar(Math.max(8, (this.R.vs || 7) * 1.1))).add(new THREE.Vector3(0, 1.2, 0)); this.p.y = 1.8; this.landed = false;
      this.q.multiply(new THREE.Quaternion().setFromAxisAngle(X, 0.12));
      this.event('Hand launch', 'ok');
    }
  }
  disarm() { this.armed = false; this.rotors.forEach(r => r.cmd = 0); }
  crash(why, cause = 'impact') { if (this.crashed) return; this.crashed = true; this.armed = false; this.why = why; this.cause = cause; this.event(why, 'bad'); }

  // sticks: { thr, yaw, pitch, roll } in -1..1 (thr 0..1 for manual multirotor throttle)
  step(dt, sticks) {
    this.t += dt;
    // a prop of the wrong hand pushes air up instead of down: fine at idle, over on its back the moment it spools up
    const rev = this.opts.propRev || [];
    if (rev.length && this.armed && !this.crashed) {
      const thr = this.plane && !this.vtol ? this.pusherThr : Math.max(sticks.thr01 || 0, sticks.thr || 0, this.altHold ? 0.5 : 0);
      this.revT = (this.revT || 0) + (thr > 0.12 ? dt : 0);
      if (this.revT > 0.45) {
        const k = rev[0], [step, slot] = k.split(':');
        this.crash(step === 'pprop' ? 'The pusher prop is on backwards: it pulled the plane backwards out of your hand.' : `Prop ${+slot + 1} is the wrong hand (CW vs CCW) for its motor: it blew air up, that corner dropped and it flipped on take-off.`, 'prop');
        return;
      }
    }
    const q = this.q, qi = q.clone().invert();
    // wind with Ornstein–Uhlenbeck gusts
    const gs = this.opts.gust || 0;
    this.gust.multiplyScalar(1 - dt / 2.5).add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5) * 0.4, (Math.random() - 0.5)).multiplyScalar(gs * Math.sqrt(dt) * 1.6));
    const air = this.v.clone().sub(this.wind).sub(this.gust);           // velocity through the air (world)
    const vb = air.clone().applyQuaternion(qi);                         // body frame
    const V = vb.length();
    // ---------- battery ----------
    const s = this.bat.s, voc = s * ocv(this.bat.chem, this.soc);
    let Itot = this.extraW / Math.max(this.Vb || voc, 1);
    for (const r of this.rotors) Itot += r.I;
    if (this.coldBat && Math.random() < dt * 0.05 * (Itot / 20)) { this.brown = 0.6; this.event('Cold joint on the battery lead: power cut out for a moment', 'bad'); }
    let Vb = Math.max(0, voc - Itot * this.bat.r);
    if (this.brown > 0) Vb *= 0.1;
    this.Vb = Vb; this.Itot = Itot;
    this.soc -= Itot * dt / 3600 / this.bat.ah; this.mah += Itot * dt / 3.6;
    this.batT += ((Itot * Itot * this.bat.r) / (0.006 * this.bat.mass) - (this.batT - 25)) * dt / 240;
    if (this.batT > 70 && !this.puffed) { this.puffed = true; this.event(`Battery at ${this.batT.toFixed(0)} °C — the pouch is puffing. Land now.`, 'bad'); }
    if (this.batT > 95) this.crash('The battery went into thermal runaway: far too much current for this pack.', 'battery');
    const vcell = Vb / s;
    if (this.armed && vcell < this.bat.ch.cut && !this.lowv) { this.lowv = true; this.event(`Low voltage: ${vcell.toFixed(2)} V/cell under load`, 'warn'); }
    if (this.armed && (vcell < 2.6 || Vb < 5.5) && this.brown <= 0 && this.Vb !== 0) { this.brown = 1.5; this.event(`Brownout: pack sagged to ${Vb.toFixed(1)} V — the flight controller rebooted`, 'bad'); }
    if (this.soc <= 0.02) { this.soc = 0.02; }
    if (this.brown > 0) this.brown -= dt;
    // ---------- range / failsafe ----------
    const dist = Math.hypot(this.p.x, this.p.z);
    const link = this.coldRx ? (Math.random() < dt * 0.15 ? 0 : 1) : 1;
    if (this.armed && (dist > this.range || link === 0) && !this.failsafe) { this.failsafe = true; this.event(link === 0 ? 'Receiver cold joint: signal dropped' : `Lost radio link at ${dist.toFixed(0)} m — failsafe`, 'bad'); }
    if (this.failsafe && dist < this.range * 0.9 && link) { this.failsafe = false; this.event('Link regained', 'ok'); }
    const fcOn = this.hasFC && this.brown <= 0;
    // ---------- controller ----------
    let st = sticks;
    if (this.failsafe) {
      if (this.posHold) { st = this.rthSticks(); if (!this.rth) { this.rth = true; this.event('GPS return-to-home', 'ok'); } }
      else st = { thr: this.altHold ? -0.3 : 0, yaw: 0, pitch: 0, roll: 0 };
    } else this.rth = false;
    const torque = v3(), force = v3();
    let collective = 0;
    const euler = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    if (this.vtol) this.vtolLogic(dt, air.length());
    const liftActive = this.multi || (this.vtol && this.mode !== 'FW');
    if (liftActive && this.armed && this.brown <= 0) collective = this.multiControl(dt, st, euler, fcOn, torque);
    // ---------- rotors ----------
    const Vsafe = Math.max(Vb, 0.5);
    const tauLimit = this.lift.length ? v3() : null;
    if (liftActive && this.B) {
      const d = [collective, torque.x, torque.z, torque.y];
      const T = this.B.map(row => row[0] * d[0] + row[1] * d[1] + row[2] * d[2] + row[3] * d[3]);
      const tm = this.mixRotors.map(r => this.tmax(r, Vsafe) * (1 - r.loose * 0.5));
      let over = 0; T.forEach((t, i) => over = Math.max(over, t - tm[i]));
      if (over > 0) for (let i = 0; i < T.length; i++) T[i] -= over;   // keep attitude authority, lose some collective
      this.sat = over > 0 || T.some(t => t < 0);
      this.mixRotors.forEach((r, i) => r.cmd = fcOn || !this.hasFC ? this.uFor(r, clamp(T[i], 0, tm[i]), Vsafe) : 0);
      if (!this.hasFC && this.multi) this.mixRotors.forEach(r => r.cmd = clamp(st.thr, 0, 1));
    } else this.lift.forEach(r => r.cmd = 0);
    if (!this.armed || this.brown > 0) this.rotors.forEach(r => r.cmd = 0);
    // plane / VTOL pusher
    if (this.push) {
      if (this.armed && this.brown <= 0) {
        if (this.vtol) {
          if (this.mode === 'Q') this.pusherThr = 0;
          else if (this.mode === 'TRANS') this.pusherThr = 1;
          else this.pusherThr = clamp(this.pusherThr + st.thrRate * dt * 0.6, 0, 1);
        } else this.pusherThr = clamp(this.pusherThr + st.thrRate * dt * 0.6, 0, 1);
        if (this.failsafe && !this.posHold) this.pusherThr = 0;
        this.push.cmd = this.pusherThr;
      }
    }
    for (const r of this.rotors) {
      if (r.dead) { r.cmd = 0; }
      if (r.cold && r.u > 0.2 && Math.random() < dt * 0.04 * r.u) { r.drop = 0.25; this.event('Desync: a cold solder joint on a motor wire', 'warn'); }
      if (r.drop > 0) { r.drop -= dt; r.cmd = 0; }
      r.u += (r.cmd - r.u) * Math.min(1, dt / r.tau);
      const mp = motorPoint(r.mo, r.pr, r.u * Vsafe, r.u, this.rEsc);
      // axial inflow unloads the prop (forward flight for pushers, climbs for lifters)
      const vax = vb.dot(r.tdir);        // speed of the disc through the air along its thrust axis
      const vp = mp.rpm / 60 * r.pr.p * IN * 1.15;
      const j = vp > 0.5 ? clamp(vax / vp, -0.5, 1.2) : 0;
      r.T = mp.T * (1 - j) * (1 - r.loose * 0.3 * (0.5 + 0.5 * Math.sin(this.t * 60)));
      r.I = (mp.ib) * clamp(1 - 0.45 * j, 0.3, 1.3); r.rpm = mp.rpm; r.im = mp.im;
      if (r.dead || r.u < 0.001) { r.T = 0; r.I = 0; r.rpm *= 0; }
      // heating: winding I²R (equilibrium rise ∝ (I/Icont)²) and ESC MOSFETs
      const icont = r.mo.imax * 0.7, esc = this.b.esc.cont;
      r.temp += ((95 * (mp.im / icont) ** 2 * (r.u > 0.01 ? 1 : 0)) - (r.temp - 25)) * dt / (25 + r.mo.mass * 0.3);
      r.escT += ((55 * (mp.im / esc) ** 2 * (r.u > 0.01 ? 1 : 0)) - (r.escT - 25)) * dt / 12;
      if (!r.dead && r.temp > 160) this.killRotor(r, `Motor burned out (${r.temp.toFixed(0)} °C windings): pulling ${mp.im.toFixed(0)} A on a ${r.mo.imax} A motor.`);
      if (!r.dead && r.escT > 125) this.killRotor(r, `ESC overheated (${r.escT.toFixed(0)} °C) at ${mp.im.toFixed(0)} A on a ${esc} A ESC and desynced.`);
      // vibration loosens unthreadlocked screws
      if (this.noThreadlock && r.lift && !r.dead) {
        r.wob += dt * r.u * r.u * (0.6 + Math.random()) * 0.012;
        if (r.wob > 1 && r.loose === 0) { r.loose = 0.2; this.event('A motor is wobbling: its screws are backing out (no threadlocker)', 'warn'); }
        if (r.loose > 0) r.loose += dt * 0.02 * r.u;
        if (r.loose > 1) this.killRotor(r, 'The motor shook its screws loose and came off the arm.');
      }
      const F = r.tdir.clone().multiplyScalar(r.T);
      force.add(F);
      torque.add(r.pos.clone().cross(F));
      torque.add(r.tdir.clone().multiplyScalar(-r.spin * r.kq * r.T));
      // gyroscopic noise when no FC: tiny asymmetries grow (multirotors are open-loop unstable)
      if (!fcOn && this.multi && r.T > 0) torque.add(new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(r.T * 0.01));
    }
    // ---------- aerodynamics ----------
    if (this.multi || this.vtol) {
      const cda = this.vtol ? 0.01 : (this.R.cda || 0.03);   // VTOL airframe drag lives in the wing's CD0
      const dh = new THREE.Vector3(vb.x, vb.y * 2.5, vb.z).multiplyScalar(-0.5 * RHO * cda * V);
      force.add(dh);
      torque.add(this.w.clone().multiplyScalar(-0.002 * this.m * (this.b.frame.arm || 0.3) ** 2 * 30));
    }
    if (this.plane && V > 0.5) this.wingAero(vb, V, st, euler, fcOn, force, torque, dt);
    // ---------- integrate ----------
    const Fw = force.applyQuaternion(q).add(new THREE.Vector3(0, -G * this.m, 0));
    const acc = Fw.divideScalar(this.m);
    this.v.addScaledVector(acc, dt);
    this.p.addScaledVector(this.v, dt);
    const Iw = new THREE.Vector3(this.I.x * this.w.x, this.I.y * this.w.y, this.I.z * this.w.z);
    const gyro = this.w.clone().cross(Iw);
    const wd = torque.sub(gyro); wd.set(wd.x / this.I.x, wd.y / this.I.y, wd.z / this.I.z);
    this.w.addScaledVector(wd, dt);
    if (this.w.length() > 60) this.w.setLength(60);
    const dq = new THREE.Quaternion(this.w.x * dt / 2, this.w.y * dt / 2, this.w.z * dt / 2, 1);
    q.multiply(dq).normalize();
    this.acc = acc;
    // ---------- ground ----------
    const up = Y.clone().applyQuaternion(q);
    if (this.p.y < this.bottom * Math.max(0.3, up.y)) {
      const vs = -this.v.y, hs = Math.hypot(this.v.x, this.v.z), tilt = Math.acos(clamp(up.y, -1, 1));
      const hardV = this.plane ? 3 : 2.5, hardH = this.plane ? Math.max(8, (this.R.vs || 6) * 1.6) : 3;
      if (!this.landed && !this.crashed && (vs > hardV || hs > hardH || tilt > (this.plane ? 0.6 : 0.9))) {
        this.crash(`Crashed: hit the ground at ${vs.toFixed(1)} m/s down, ${hs.toFixed(1)} m/s across, ${(tilt * 57.3).toFixed(0)}° tilt.`, 'impact');
      }
      this.p.y = this.bottom * Math.max(0.3, up.y);
      if (this.v.y < 0) this.v.y = 0;
      const mu = this.plane ? (this.b.frame.id === 'w_trainer' ? 0.04 : 0.5) : 0.9;
      const fr = Math.min(1, mu * G * dt / Math.max(hs, 1e-3));
      this.v.x *= 1 - fr; this.v.z *= 1 - fr;
      if (this.crashed) { this.v.multiplyScalar(0.9); this.w.multiplyScalar(0.9); }
      else {
        // settle level on the gear
        const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
        if (!this.plane || this.v.length() < 2) { e.x *= 0.85; e.z *= 0.85; q.setFromEuler(e); this.w.multiplyScalar(0.8); }
      }
      if (!this.landed && !this.crashed && this.v.length() < 0.6) { this.landed = true; if (this.armed && this.t > 2) this.event('Landed', 'ok'); }
    } else if (this.p.y > this.bottom + 0.15) this.landed = false;
    if (this.armed && this.landed && this.multi && collective < this.m * G * 0.3 && this.t > 1 && st.thr < 0.05 && !this.altHold) { /* idle on ground */ }
    if (this.p.y > 400) this.p.y = 400;
    if (!Number.isFinite(this.p.x + this.v.x + this.q.x + this.w.x)) { this.p.set(0, this.bottom, 0); this.v.set(0, 0, 0); this.w.set(0, 0, 0); this.q.identity(); this.crash('Numerical tumble — the airframe tore itself apart.', 'impact'); }
  }

  vtolLogic(dt, airspeed) {
    if (this.mode === 'TRANS') {
      this.transT = (this.transT || 0) + dt;
      if (airspeed > (this.R.vs || 10) * 1.1) { this.mode = 'FW'; this.pusherThr = 1; this.event(`Transition complete at ${airspeed.toFixed(1)} m/s — wing-borne, lift motors off`, 'ok'); }
      else if (this.transT > 25) { this.mode = 'Q'; this.event(`Transition failed: the pusher only reached ${airspeed.toFixed(1)} m/s (needs ${((this.R.vs || 10) * 1.1).toFixed(1)}). Back to hover.`, 'bad'); }
    } else this.transT = 0;
  }
  transition() {
    if (!this.vtol || !this.armed) return;
    if (this.mode === 'Q') { this.mode = 'TRANS'; this.event('Forward transition: pusher to full', 'ok'); }
    else { this.mode = 'Q'; this.pusherThr = 0; this.integ.set(0, 0, 0); this.event('Back-transition: lift motors on, hovering', 'ok'); }
  }
  killRotor(r, why) {
    r.dead = true; r.why = why; this.event(why, 'bad');
    if (this.multi || this.vtol) { this.buildMixer(); const alive = this.lift.filter(x => !x.dead).length; if (this.lift.length - alive === 1 && this.lift.length >= 6) this.event(`${alive} motors left: the flight controller re-mixed around the failure. Land now.`, 'warn'); }
  }
  failMotor() { const r = this.lift.find(x => !x.dead) || this.push; if (r) this.killRotor(r, 'Motor failure injected.'); }

  rthSticks() {
    const to = this.p.clone().negate(); to.y = 0; const d = to.length();
    const e = new THREE.Euler().setFromQuaternion(this.q, 'YXZ');
    const hdg = Math.atan2(-to.x, -to.z), dy = ((hdg - e.y + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    return { thr: this.p.y < 25 ? 0.5 : 0, yaw: clamp(dy * 1.5, -1, 1), pitch: d > 3 ? clamp(d / 20, 0, 1) * (Math.abs(dy) < 0.5 ? 1 : 0.2) : 0, roll: 0, thrRate: 0, land: d < 3 };
  }

  // Multirotor / VTOL hover controller: returns collective thrust (N), writes body torque demands into `torque`.
  multiControl(dt, st, e, fcOn, torque) {
    const q = this.q, m = this.m, I = this.I;
    if (!fcOn) {
      if (this.hasFC) return 0;
      // no flight controller: throttle goes straight to the ESCs
      return clamp(st.thr, 0, 1) * this.lift.reduce((s, r) => s + this.tmax(r, this.Vb), 0);
    }
    const yaw = e.y;
    let tiltP, tiltR;
    const hv = new THREE.Vector3(this.v.x, 0, this.v.z);
    if (this.posHold && !this.acro && !(this.vtol && this.mode === 'TRANS')) {
      // velocity control in the heading frame (GPS)
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const vmax = this.type === 'fpv' ? 15 : 10;
      const vcmd = fwd.clone().multiplyScalar(st.pitch * vmax).add(right.clone().multiplyScalar(st.roll * vmax));
      const acmd = vcmd.sub(hv).multiplyScalar(1.6);
      const lim = Math.tan(this.maxTilt * 0.8) * G; if (acmd.length() > lim) acmd.setLength(lim);
      tiltP = Math.atan2(acmd.dot(fwd), G); tiltR = Math.atan2(acmd.dot(right), G);
    } else { tiltP = st.pitch * this.maxTilt; tiltR = st.roll * this.maxTilt; }
    // attitude → body rate commands
    const rateCmd = v3();
    if (this.acro) {
      const rmax = 10; rateCmd.set(-st.pitch * rmax, -st.yaw * rmax * 0.6, -st.roll * rmax);
    } else {
      const qd = new THREE.Quaternion().setFromEuler(new THREE.Euler(-tiltP, yaw, -tiltR, 'YXZ'));
      const qe = q.clone().invert().multiply(qd); if (qe.w < 0) { qe.x *= -1; qe.y *= -1; qe.z *= -1; qe.w *= -1; }
      const kp = 9;
      rateCmd.set(2 * qe.x * kp, 0, 2 * qe.z * kp);
      rateCmd.y = -st.yaw * (this.type === 'fpv' ? 6 : 2.2);
    }
    const err = rateCmd.sub(this.w);
    this.integ.addScaledVector(err, dt); this.integ.clampScalar(-2, 2);
    const kr = 28, ki = 40;
    torque.set(I.x * (kr * err.x + ki * this.integ.x), I.y * (kr * 0.5 * err.y + ki * 0.3 * this.integ.y), I.z * (kr * err.z + ki * this.integ.z));
    // collective
    const up = Y.clone().applyQuaternion(q), cosT = Math.max(0.35, up.y);
    let F;
    if (this.altHold && !this.acro) {
      const vzCmd = (st.land ? -0.8 : st.thr * 3.5);
      const ez = vzCmd - this.v.y; this.iz = clamp(this.iz + ez * dt, -3, 3);
      F = m * (G + 3.2 * ez + 1.2 * this.iz) / cosT;
      if (this.landed && vzCmd <= 0.05) F = m * G * 0.2;
    } else {
      // manual throttle: stick is 0..1 of max thrust, with a hover-centred expo
      const tm = this.lift.reduce((s, r) => s + (r.dead ? 0 : this.tmax(r, this.Vb)), 0);
      const x = clamp(st.thr01, 0, 1), hov = clamp(m * G / Math.max(tm, 1e-3), 0.05, 0.95);
      const y = x < 0.5 ? hov * (x / 0.5) ** 1.3 : hov + (1 - hov) * ((x - 0.5) / 0.5) ** 1.3;
      F = y * tm;
    }
    return Math.max(0, F);
  }

  wingAero(vb, V, st, e, fcOn, force, torque, dt) {
    const f = this.b.frame, S = f.area, c = f.mac, bspan = f.span, qbar = 0.5 * RHO * V * V;
    const alpha = Math.atan2(-vb.y, -vb.z), beta = Math.asin(clamp(vb.x / V, -1, 1));
    // lift curve with stall
    const a = alpha + this.a0, as = this.astall + this.a0;
    let CL;
    if (Math.abs(a) <= as) CL = this.cla * a;
    else { const over = Math.abs(a) - as; CL = Math.sign(a) * f.clmax * Math.max(0.55, 1 - over * 2.2) * (Math.abs(alpha) > 1.2 ? Math.cos(alpha) : 1); }
    this.stalled = Math.abs(a) > as;
    const CD = f.cd0 + this.k * CL * CL + (this.stalled ? 1.1 * Math.sin(alpha) ** 2 : 0) + (this.R.cdaX || 0) / S;
    const vhat = vb.clone().divideScalar(V);
    const ldir = new THREE.Vector3().crossVectors(X, vhat); if (ldir.lengthSq() < 1e-6) ldir.set(0, 1, 0); ldir.normalize();
    force.addScaledVector(ldir, CL * qbar * S);
    force.addScaledVector(vhat, -CD * qbar * S);
    force.x += -0.6 * beta * qbar * S * 0.3;
    // angular rates in aero convention
    const Vh = Math.max(V, 4);
    const p = -this.w.z, qr = this.w.x, r = -this.w.y;
    const ph = p * bspan / (2 * Vh), qh = qr * c / (2 * Vh), rh = r * bspan / (2 * Vh);
    // surfaces from the controller
    let da = 0, de = 0, dr = 0;
    const dmax = 0.4;
    const fw = !this.vtol || this.mode !== 'Q';
    if (fcOn && (this.fc.wing || this.fc.vtol || this.vtol || this.type === 'wing')) {
      const bank = -e.z, pitch = e.x;
      const bankCmd = st.roll * 0.8;
      let pitchCmd;
      if (this.fc.baro) {
        // altitude-hold (fly-by-wire B): stick = climb rate; integrator finds the trim pitch; stall protection
        const vzCmd = -st.pitch * 4, ez = vzCmd - this.v.y;
        this.ith = clamp((this.ith ?? 0.05) + 0.04 * ez * dt, -0.2, 0.35);
        pitchCmd = clamp(this.ith + 0.09 * ez, -0.4, 0.45);
        const vs = this.R.vs || 8; if (V < vs * 1.12) pitchCmd = Math.min(pitchCmd, 0.02 + (V / vs - 1.02) * 1.5);
      } else pitchCmd = -st.pitch * 0.45 + 0.03;
      da = clamp(2.2 * (bankCmd - bank) - 0.35 * p, -dmax, dmax);
      de = clamp(1.8 * (pitchCmd - pitch) - 0.25 * qr + 0.3 * Math.max(0, bank * bank) , -dmax, dmax);
      dr = clamp(st.yaw * dmax + 0.3 * beta, -dmax, dmax);
    } else { da = st.roll * dmax; de = -st.pitch * dmax; dr = st.yaw * dmax; }
    if (!fw) { da *= 0.3; de *= 0.3; }
    this.surf = { da, de, dr };
    // pitch: static stability from the margin, trimmed near cruise; damping; elevator
    const cm0 = this.sm * this.clTrim;
    const Cm = cm0 - this.sm * CL - 14 * qh + 1.1 * de;
    const Cl = 0.22 * da - 0.5 * ph - 0.06 * beta;
    const Cn = 0.08 * beta - 0.12 * rh + 0.06 * dr - 0.02 * da;
    torque.x += qbar * S * c * Cm;
    torque.z += -qbar * S * bspan * Cl;
    torque.y += -qbar * S * bspan * Cn;
  }

  // telemetry snapshot
  get telem() {
    const e = new THREE.Euler().setFromQuaternion(this.q, 'YXZ');
    return {
      alt: this.p.y - this.bottom, spd: this.v.length(), vs: this.v.y, hdg: ((-e.y * 57.3) % 360 + 360) % 360, pitch: e.x * 57.3, roll: -e.z * 57.3,
      vb: this.Vb, vcell: this.Vb / this.bat.s, I: this.Itot, P: this.Vb * this.Itot, mah: this.mah, soc: this.soc, batT: this.batT,
      dist: Math.hypot(this.p.x, this.p.z), thr: this.lift.length ? this.lift.reduce((s, r) => s + r.u, 0) / this.lift.length : 0, push: this.push ? this.push.u : 0,
      mT: Math.max(...this.rotors.map(r => r.temp)), eT: Math.max(...this.rotors.map(r => r.escT)), air: this.v.clone().sub(this.wind).length(),
    };
  }
}
