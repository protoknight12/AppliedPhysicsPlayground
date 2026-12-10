// Drone Workshop — performance physics.
// Motor: DC machine with winding resistance and no-load current (Kt = 1/Kv); prop: static thrust and power
// coefficients T = Ct·ρ·n²·D⁴, P = Cp·ρ·n³·D⁵; the two meet where motor torque = prop torque.
// Battery: open-circuit voltage curve vs state of charge with internal resistance, so the pack sags under load.
// Nothing here is a lookup of "good" builds: overspec'd parts lose because of mass, current and sag.
import { CHEM, buildSteps } from './parts.js';

export const RHO = 1.225, G = 9.80665, IN = 0.0254, SOUND = 343;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function propCoef(prop) {
  const pd = prop.p / prop.d, bf = prop.b / 2;
  // Static coefficients fitted to wind-tunnel data for hobby props; small props run at low Reynolds number
  // (less thrust per watt), so Ct drops with diameter. Cp includes blade flex and hub losses.
  const re = Math.min(1, 0.8 + 0.02 * prop.d);
  return { ct: (0.09 + 0.06 * pd) * Math.pow(bf, 0.55) * re, cp: 1.15 * (0.035 + 0.075 * pd * pd) * Math.pow(bf, 0.8), D: prop.d * IN, pd };
}

// Motor + prop at an average terminal voltage V (= throttle × bus voltage, the ESC's PWM).
// Returns rpm, motor current, thrust (N), shaft power and the current drawn from the bus (duty × motor current).
export function motorPoint(motor, prop, V, duty = 1, rEsc = 0.004) {
  const pc = prop._c || (prop._c = propCoef(prop));
  if (V <= 0.05) return { rpm: 0, im: 0, ib: 0, T: 0, Q: 0, P: 0, tip: 0 };
  // effective loop resistance: datasheet winding resistance is measured cold at DC; hot copper, AC/commutation
  // losses, ESC MOSFETs and the wiring roughly triple it in practice (fitted to bench thrust-stand data)
  const kvr = motor.kv * TAU / 60, kt = 1 / kvr, R = motor.rm * 2.8 + rEsc + 0.02, D = pc.D;
  const qProp = w => { const n = w / TAU, tip = w * D / 2, mach = tip / SOUND, comp = mach > 0.75 ? 1 + 3 * (mach - 0.75) ** 2 : 1; return pc.cp * comp * RHO * n * n * Math.pow(D, 5) / TAU; };
  let lo = 0, hi = kvr * V;
  for (let i = 0; i < 40; i++) {
    const w = (lo + hi) / 2, im = (V - w / kvr) / R, qm = kt * (im - motor.i0);
    if (qm > qProp(w)) lo = w; else hi = w;
  }
  const w = (lo + hi) / 2, im = Math.max(motor.i0, (V - w / kvr) / R), n = w / TAU, tip = w * D / 2;
  const mach = tip / SOUND, lossT = mach > 0.75 ? 1 - 1.5 * (mach - 0.75) ** 2 : 1;
  const T = pc.ct * lossT * RHO * n * n * Math.pow(D, 4);
  return { rpm: w * 60 / TAU, im, ib: im * duty, T, Q: qProp(w), P: qProp(w) * w, tip, w };
}

export function ocv(chem, soc) {
  const t = CHEM[chem].ocv, x = clamp(soc, 0, 1) * 10, i = Math.min(9, Math.floor(x));
  return t[i] + (t[i + 1] - t[i]) * (x - i);
}

// N identical motors at throttle u on a battery at state of charge soc. Bus sag solved by fixed-point iteration.
export function rotorSet(motor, prop, n, bat, u, soc = 1, extraA = 0, rEsc = 0.004) {
  const voc = ocv(bat.chem, soc) * bat.s;
  let vb = voc, p;
  for (let k = 0; k < 6; k++) {
    p = motorPoint(motor, prop, u * vb, u, rEsc);
    const itot = p.ib * n + extraA / Math.max(vb, 1);
    vb = Math.max(0.1, voc - itot * bat.r);
  }
  return { ...p, vb, voc, itot: p.ib * n + extraA / vb, Ttot: p.T * n };
}

// Throttle that gives total thrust Tneed (bisection). Returns null if not reachable.
export function throttleFor(motor, prop, n, bat, Tneed, soc = 1, extraW = 0, rEsc) {
  const full = rotorSet(motor, prop, n, bat, 1, soc, extraW, rEsc);
  if (full.Ttot < Tneed) return null;
  let lo = 0, hi = 1, r = full;
  for (let i = 0; i < 28; i++) { const u = (lo + hi) / 2; r = rotorSet(motor, prop, n, bat, u, soc, extraW, rEsc); if (r.Ttot < Tneed) lo = u; else hi = u; }
  return { u: (lo + hi) / 2, ...r };
}

// Time to 20 % reserve (or loaded cut-off) at a constant thrust demand, integrating the battery state.
export function endurance(bat, power) {
  // power(soc) -> { itot, vb } or null when it can no longer hold the demand
  let soc = 1, t = 0, dt = 5;
  const ah = bat.ah, cut = bat.ch.cut * bat.s;
  while (soc > 0.2 && t < 4 * 3600) {
    const st = power(soc); if (!st || st.vb < cut) break;
    soc -= st.itot * dt / 3600 / ah; t += dt;
  }
  return t;
}

// ---------- layout: where parts sit (body frame: x right, y up, z forward), for CG and inertia ----------
// Planes: x along the fuselage measured aft of the wing leading edge (m). bat: battery slide range.
export const PLANE_LAYOUT = {
  // frame: CG of the empty airframe (the tail's weight pulls it aft); lift: centre of the VTOL lift booms
  w_trainer: { motor: -0.33, frame: 0.2, bat: [-0.24, 0.04], fc: 0.05, cam: -0.3, tail: 0.62 },
  w_flying: { motor: 0.27, frame: 0.03, bat: [-0.16, 0.06], fc: 0.05, cam: -0.14, tail: 0.24 },
  w_lr: { motor: 0.32, frame: 0.15, bat: [-0.34, 0.04], fc: 0.02, cam: -0.42, tail: 0.85 },
  w_glider: { motor: -0.42, frame: 0.165, bat: [-0.32, 0.02], fc: 0.0, cam: -0.38, tail: 0.95 },
  v_16: { motor: 0.33, frame: 0.18, bat: [-0.3, 0.06], fc: 0.04, cam: -0.36, tail: 0.85, lift: 0.06 },
  v_24: { motor: 0.42, frame: 0.2, bat: [-0.4, 0.08], fc: 0.05, cam: -0.46, tail: 1.1, lift: 0.075 },
};

const avionicsW = b => 0.7 + (b.fc && !b.fc.none ? (b.fc.id === 'fc_h7' ? 1.5 : 0.6) : 0) + ['camera', 'gps'].reduce((s, k) => s + (b[k] ? b[k].w || 0 : 0), 0);
const sumMass = (list) => list.reduce((s, [m]) => s + m, 0);

export function analyze(type, b) {
  const R = { type, issues: [], parts: [], ok: false };
  const issue = (sev, text, fix = '', key = '') => R.issues.push({ sev, text, fix, key });
  const f = b.frame, multi = type === 'camera' || type === 'fpv', vt = type === 'vtol', plane = type === 'wing' || vt;
  if (!f) { issue('bad', 'Pick a frame to start.'); return R; }
  const bat = b.battery;
  const nLift = multi || vt ? f.arms : 0;
  const nEsc = multi ? f.arms : vt ? 5 : 1;
  const extraW = avionicsW(b);
  // ---- mass list: [g, x, y, z] ----
  const M = [];
  const put = (name, g, x = 0, y = 0, z = 0) => { if (g > 0) { M.push([g, x, y, z]); R.parts.push({ name, g }); } };
  const batPos = b.batPos ?? 0;
  if (multi) {
    put('Frame', f.mass, 0, 0, 0);
    const arm = f.arm;
    if (b.motor) for (let i = 0; i < f.arms; i++) { const a = TAU * (i + 0.5) / f.arms; put(i ? null : `Motors ×${f.arms}`, 0); M.push([b.motor.mass, Math.sin(a) * arm, 0.02, Math.cos(a) * arm]); }
    if (b.motor) R.parts[R.parts.length - 1].g = b.motor.mass * f.arms;
    if (b.prop) { R.parts.push({ name: `Props ×${f.arms}`, g: b.prop.mass * f.arms }); for (let i = 0; i < f.arms; i++) { const a = TAU * (i + 0.5) / f.arms; M.push([b.prop.mass, Math.sin(a) * arm, 0.04, Math.cos(a) * arm]); } }
    if (b.esc) put('ESC' + (b.esc.ch === 1 ? ` ×${f.arms}` : ''), b.esc.mass * (b.esc.ch === 1 ? f.arms : 1), 0, 0.01, 0);
    if (b.fc) put('Flight controller', b.fc.mass, 0, 0.02, 0);
    if (bat) put('Battery', bat.mass, 0, type === 'fpv' ? 0.03 : -0.02, batPos * arm * 0.45);
    if (b.rx) put('Receiver', b.rx.mass, 0, 0.02, -arm * 0.2);
    if (b.antenna) put('Antenna', b.antenna.mass, 0, 0.03, -arm * 0.5);
    if (b.camera && b.camera.mass) put(b.camera.name, b.camera.mass, 0, b.camera.id === 'c_gimbal' || b.camera.id === 'c_mapping' ? -0.06 : 0.02, b.camera.fpv ? arm * 0.5 : b.camera.id === 'c_action' ? arm * 0.25 : arm * 0.42);
    if (b.gps && b.gps.mass) put('GPS', b.gps.mass, 0, 0.1, -arm * 0.25);
    if (b.payload && b.payload.mass) put(b.payload.name, b.payload.mass, 0, -0.12, 0);
    put('Wiring, screws, straps', Math.round(f.mass * 0.08 + 8), 0, 0, 0);
  } else {
    const L = PLANE_LAYOUT[f.id];
    put('Airframe', f.mass, L.frame);
    const mot = vt ? b.motor2 : b.motor, pp = vt ? b.prop2 : b.prop;
    if (mot) put(vt ? 'Pusher motor' : 'Motor', mot.mass, L.motor);
    if (pp) put(vt ? 'Pusher prop' : 'Prop', pp.mass, L.motor);
    if (vt && b.motor) { R.parts.push({ name: 'Lift motors ×4', g: b.motor.mass * 4 }); for (let i = 0; i < 4; i++) M.push([b.motor.mass, L.lift + (i < 2 ? -1 : 1) * f.arm, 0.05, (i % 2 ? 1 : -1) * f.span * 0.2]); }
    if (vt && b.prop) { R.parts.push({ name: 'Lift props ×4', g: b.prop.mass * 4 }); for (let i = 0; i < 4; i++) M.push([b.prop.mass, L.lift + (i < 2 ? -1 : 1) * f.arm, 0.08, (i % 2 ? 1 : -1) * f.span * 0.2]); }
    if (b.esc) put(vt ? 'ESC ×5' : 'ESC', b.esc.mass * nEsc, vt ? 0.08 : (L.motor < 0 ? L.motor + 0.08 : L.motor - 0.1));
    if (b.servo) put(`Servos ×${f.servos}`, b.servo.mass * f.servos, f.mac * 0.7);
    if (b.fc && !b.fc.none) put('Flight controller', b.fc.mass, L.fc);
    if (bat) put('Battery', bat.mass, L.bat[0] + (L.bat[1] - L.bat[0]) * (1 - batPos) / 2);   // batPos +1 = towards the nose
    if (b.rx) put('Receiver', b.rx.mass, L.fc + 0.05);
    if (b.antenna) put('Antenna', b.antenna.mass, L.fc + 0.15);
    if (b.camera && b.camera.mass) put(b.camera.name, b.camera.mass, L.cam);
    if (b.gps && b.gps.mass) put('GPS', b.gps.mass, L.fc + 0.08);
    if (b.payload && b.payload.mass) put(b.payload.name, b.payload.mass, f.mac * 0.3);
    put('Wiring, linkages, glue', Math.round(f.mass * 0.06 + 10), L.frame);
  }
  R.parts = R.parts.filter(p => p.name);
  const mass = sumMass(M) / 1000; R.mass = mass; R.W = mass * G;
  R.price = ['frame', 'motor', 'prop', 'motor2', 'prop2', 'esc', 'servo', 'fc', 'battery', 'rx', 'antenna', 'gps', 'camera', 'payload'].reduce((s, k) => {
    const p = b[k]; if (!p) return s;
    const mult = k === 'motor' ? (nLift || 1) : k === 'esc' ? (p.ch === 1 ? nEsc : 1) : k === 'servo' ? f.servos : k === 'prop' && type === 'wing' ? 0.5 : k === 'prop2' ? 0.5 : 1;
    return s + p.price * mult;
  }, 0);

  // ---- compatibility ----
  const need = multi ? ['motor', 'prop', 'esc', 'fc', 'battery', 'rx', 'antenna'] : vt ? ['motor', 'prop', 'motor2', 'prop2', 'esc', 'servo', 'fc', 'battery', 'rx', 'antenna'] : ['motor', 'prop', 'esc', 'servo', 'fc', 'battery', 'rx', 'antenna'];
  const missing = need.filter(k => !b[k]);
  if (missing.length) issue('bad', `Missing: ${missing.join(', ')}.`);
  if ((multi || vt) && b.motor && !f.mounts.includes(b.motor.mount)) issue('bad', `The ${b.motor.name} has a ${b.motor.mount} mm bolt pattern; the ${f.name} arms are drilled for ${f.mounts.join(' / ')} mm. The holes don't line up.`, 'Pick a motor that matches the arm bolt pattern.', 'fit');
  if ((multi || vt) && b.prop && b.prop.d > f.maxProp) issue('bad', `${b.prop.d}" props on a frame cleared for ${f.maxProp}": the blades will hit the arms / each other at spin-up.`, 'Use smaller props or a bigger frame.', 'strike');
  if (vt && b.prop2 && b.prop2.d > f.maxPusher) issue('bad', `The ${b.prop2.d}" pusher prop is too big for the ${f.maxPusher}" tail opening — it will chew the booms.`, '', 'strike');
  if (type === 'wing' && b.prop && b.prop.d > f.maxProp) issue('bad', `A ${b.prop.d}" prop won't clear the ${f.tractor ? 'ground on take-off' : 'fuselage'} (max ${f.maxProp}").`, '', 'strike');
  if (b.esc) {
    if (b.esc.ch === 4 && (plane || f.arms !== 4)) issue('bad', `A 4-in-1 ESC only drives a quad's four motors${plane ? ' sitting in the stack — use single ESCs on a plane' : `; this frame has ${f.arms}`}.`, 'Use single ESCs.', 'fit');
    else if (multi && b.esc.ch === 4 && !f.stacks.includes(b.esc.stack)) issue('bad', `The ${b.esc.stack} ESC doesn't fit the frame's ${f.stacks.join(' / ')} stack holes.`, '', 'fit');
    if (bat && bat.s > b.esc.cells[1]) issue('bad', `${bat.s}S (${(bat.s * bat.ch.full).toFixed(1)} V full) is over the ESC's ${b.esc.cells[1]}S rating: its MOSFETs and capacitors will fail at first plug-in.`, 'Use an HV ESC or fewer cells.', 'esc_volt');
    if (bat && bat.s < b.esc.cells[0]) issue('warn', `${bat.s}S is below the ESC's ${b.esc.cells[0]}S minimum — its BEC and gate drivers brown out.`, '', 'esc_low');
  }
  if (b.fc && !b.fc.none) {
    if (bat && bat.s > b.fc.cells[1]) issue('bad', `The flight controller's regulator is rated ${b.fc.cells[1]}S — ${bat.s}S will burn it out.`, '', 'fc_volt');
    if (multi && b.fc.stack !== 'velcro' && !f.stacks.includes(b.fc.stack) && !(b.fc.alt && f.stacks.includes(b.fc.alt))) issue('bad', `The ${b.fc.stack} flight controller doesn't fit the frame's ${f.stacks.join(' / ')} stack.`, '', 'fit');
  }
  if (multi && b.fc && b.fc.none) issue('bad', 'A multirotor is aerodynamically unstable: without a gyro flight controller adjusting the motors hundreds of times a second it flips on take-off.', 'Fit a flight controller.', 'nofc');
  if (vt && b.fc && !b.fc.vtol) issue('bad', `The ${b.fc.name} has no quadplane firmware: it can't blend lift motors into wing flight.`, 'Use the H7 autopilot.', 'novtol');
  if (b.rx && b.antenna) {
    const bandOk = b.antenna.band === 0 || b.antenna.band === b.rx.band;
    R.radio = b.rx.range * (bandOk ? b.antenna.gain : 0.12);
    if (!bandOk) issue('warn', `A ${b.antenna.band} GHz antenna on a ${b.rx.band} GHz receiver: wrong length for the wavelength (λ = ${(30 / b.rx.band).toFixed(0)} cm), so almost nothing gets through. Range ≈ ${(R.radio * 1000).toFixed(0)} m.`, 'Match the antenna band to the receiver.', 'band');
    if (b.antenna.id === 'a_stub') issue('info', 'Bare wire stub: expect failsafes past a few hundred metres.');
  }
  if (b.gps && b.gps.gps && b.fc && !b.fc.gps && !b.fc.baro) issue('info', 'The GPS is fitted but this FC can only log it — no position hold.');
  if (b.camera && b.camera.mapping && !(b.gps && b.gps.gps && b.fc && b.fc.gps)) issue('warn', 'A mapping camera needs GPS + an autopilot to fly survey lines and geotag photos.');
  if (bat && b.motor && multi && (bat.s < b.motor.cells[0] - 1 || bat.s > b.motor.cells[1] + 1)) issue('warn', `${b.motor.name} is wound for ${b.motor.cells[0]}–${b.motor.cells[1]}S; on ${bat.s}S it will ${bat.s > b.motor.cells[1] ? 'spin far faster than its props can take — huge current' : 'be weak and sluggish'}.`);
  if (b.servo && plane) {
    const need = f.area * 0.0075 * 28 * 28 / (f.servos / 2);
    if (b.servo.torque < need) issue('warn', `Control loads at speed need ~${need.toFixed(1)} kg·cm per servo; the ${b.servo.name} gives ${b.servo.torque}. Surfaces will blow back and can flutter.`, 'Use stronger servos.', 'servo');
  }
  if (R.issues.some(i => i.sev === 'bad' && ['Missing'].some(w => i.text.startsWith(w)))) { R.ok = false; }

  // ---- CG ----
  const cg = [0, 0, 0]; for (const [g, x, y, z] of M) { cg[0] += g * x; cg[1] += g * y; cg[2] += g * z; }
  const msum = sumMass(M) || 1; R.cg = cg.map(v => v / msum);
  // inertia (kg m²) about the CG; add a plate term for the frame
  const I = [0, 0, 0];
  for (const [g, x, y, z] of M) { const m = g / 1000, dx = x - R.cg[0], dy = y - R.cg[1], dz = z - R.cg[2]; I[0] += m * (dy * dy + dz * dz); I[1] += m * (dx * dx + dz * dz); I[2] += m * (dx * dx + dy * dy); }
  const span = plane ? f.span : f.arm * 2;
  R.I = I.map(v => v + mass * span * span * 0.01 + 1e-4);

  if (!bat || !b.motor || !b.prop || !b.esc) return R;
  const rEsc = b.esc.r;
  // ---- lift system (multirotor and VTOL hover) ----
  if (multi || vt) {
    const motor = b.motor, prop = b.prop, n = nLift;
    const full = rotorSet(motor, prop, n, bat, 1, 1, extraW, rEsc);
    R.full = full; R.tw = full.Ttot / R.W; R.maxThrustG = full.T / G * 1000;
    R.iMaxMotor = full.im; R.iMaxTotal = full.itot; R.rpmMax = full.rpm; R.tipMach = full.tip / SOUND;
    R.unloadedRpm = motor.kv * bat.s * bat.ch.full;
    R.curve = []; for (let i = 0; i <= 20; i++) { const s = rotorSet(motor, prop, n, bat, i / 20, 0.9, extraW, rEsc); R.curve.push({ u: i / 20, T: s.T, i: s.itot, im: s.im, rpm: s.rpm, vb: s.vb }); }
    const hov = throttleFor(motor, prop, n, bat, R.W, 0.9, extraW, rEsc);
    if (hov) { R.hover = hov; R.hoverU = hov.u; R.hoverI = hov.itot; R.gPerW = (R.W / G * 1000) / (hov.itot * hov.vb); R.hoverPower = hov.itot * hov.vb; }
    // CG offset: thrust centroid at the geometric centre; motors on the heavy side work harder
    const off = Math.hypot(R.cg[0], R.cg[2]);
    R.cgOff = off; R.cgPct = off / (f.arm * Math.SQRT1_2);
    // endurance
    const prof = type === 'fpv' ? 1.7 : vt ? 1 : 1.12;
    R.hoverTime = endurance(bat, soc => { const h = throttleFor(motor, prop, n, bat, R.W, soc, extraW, rEsc); return h && h.u < 0.98 ? h : null; });
    R.mixedTime = endurance(bat, soc => { const h = throttleFor(motor, prop, n, bat, R.W * prof, soc, extraW, rEsc); return h && h.u < 0.99 ? h : null; });
    // top speed: tilt until vertical thrust = weight
    const cda = (f.cda || 0.03) + (b.camera && b.camera.mass > 100 ? 0.006 : 0) + (b.payload && b.payload.mass ? 0.01 + b.payload.mass / 1e5 : 0) + (bat.mass / 1e5);
    R.cda = cda;
    R.vmax = full.Ttot > R.W ? Math.sqrt(2 * Math.sqrt(full.Ttot ** 2 - R.W ** 2) / (RHO * cda)) : 0;
    // battery stress
    R.batC = full.itot / bat.ah;
    // flight-time vs capacity sweep (same chemistry / S / C)
    if (multi) R.sweep = sweepCapacity(type, b, prof);
    // ---- issues from physics ----
    if (R.tw < 1) issue('bad', `Thrust-to-weight ${R.tw.toFixed(2)}: full throttle lifts only ${(full.Ttot / G).toFixed(2)} kg of the ${mass.toFixed(2)} kg. It won't leave the ground.`, 'Lighter battery/payload, bigger props or more cells.', 'tw');
    else if (R.tw < (type === 'fpv' ? 3 : 1.7)) issue('warn', `Thrust-to-weight ${R.tw.toFixed(2)} — ${type === 'fpv' ? 'an FPV quad wants 5+ to fly freestyle' : 'needs ≥ 2 for control margin in gusts'}.`, '', 'tw');
    if (hov && hov.u > 0.72) issue('warn', `Hover at ${(hov.u * 100).toFixed(0)} % throttle: almost no headroom to correct a gust or a descent.`, '', 'hover');
    const iMot = full.im;
    if (iMot > motor.imax) issue(iMot > motor.imax * 1.3 ? 'bad' : 'warn', `Each motor pulls ${iMot.toFixed(1)} A at full throttle — rated ${motor.imax} A for 10 s. ${iMot > motor.imax * 1.3 ? 'Windings will cook in seconds.' : 'Keep punch-outs short.'}`, prop.d >= 5 ? 'Smaller/lower-pitch prop or lower-KV motor.' : 'Lower KV or fewer cells.', 'motor_i');
    if (iMot > b.esc.cont) issue(iMot > b.esc.cont * 1.25 ? 'bad' : 'warn', `${iMot.toFixed(1)} A per motor through a ${b.esc.cont} A ESC: the MOSFETs overheat and desync.`, 'Bigger ESC.', 'esc_i');
    if (full.itot > bat.imax) issue(full.itot > bat.imax * 1.5 ? 'bad' : 'warn', `Full throttle draws ${full.itot.toFixed(0)} A = ${R.batC.toFixed(0)}C from a pack rated ${bat.chem === 'liion' ? bat.imax.toFixed(0) + ' A' : bat.c + 'C'}. It sags to ${(full.vb / bat.s).toFixed(2)} V/cell and heats up${full.itot > bat.imax * 1.5 ? ' — expect a puffed pack or brownout' : ''}.`, bat.chem === 'liion' ? 'Li-ion is for gentle cruising — use LiPo or more P groups.' : 'Higher C or more capacity.', 'bat_i');
    if (full.vb / bat.s < bat.ch.cut + 0.1 && full.itot <= bat.imax * 1.5) issue('warn', `Voltage sags to ${(full.vb / bat.s).toFixed(2)} V/cell at full throttle — near cut-off.`);
    if (R.tipMach > 0.8) issue('warn', `Prop tips reach Mach ${R.tipMach.toFixed(2)}: shock losses, noise and wasted power.`, 'Lower KV or fewer cells for this prop size.', 'mach');
    if (multi && R.cgPct > 0.08) issue(R.cgPct > 0.25 ? 'bad' : 'warn', `CG is ${(off * 1000).toFixed(0)} mm off centre: the ${R.cg[2] > 0 ? 'front' : 'rear'} motors carry ${(R.cgPct * 100).toFixed(0)} % more load and the drone drifts${R.cgPct > 0.25 ? '; the FC will run out of authority' : ''}.`, 'Slide the battery to balance it.', 'cg');
    if (multi && mass * 1000 > f.maxAUW) issue('warn', `${(mass * 1000).toFixed(0)} g is over the frame's ${f.maxAUW} g design weight — the arms flex and vibrate.`);
    if (type === 'fpv' && mass < 0.25) issue('info', `Sub-250 g (${(mass * 1000).toFixed(0)} g): no registration in many countries.`);
  }
  // ---- wing-borne flight ----
  if (plane) {
    const mot = vt ? b.motor2 : b.motor, pp = vt ? b.prop2 : b.prop;
    if (mot && pp) {
      const L = PLANE_LAYOUT[f.id];
      const AR = f.span * f.span / f.area, k = 1 / (Math.PI * f.e * AR);
      const cdaX = (b.camera && b.camera.mass > 100 ? 0.004 : 0) + (b.payload && b.payload.mass ? 0.008 : 0) + (vt && b.prop ? 0.0015 * 4 * b.prop.d / 12 : 0);
      R.AR = AR; R.k = k; R.cdaX = cdaX;
      R.vs = Math.sqrt(2 * R.W / (RHO * f.area * f.clmax));
      R.wingLoad = mass * 1000 / (f.area * 100);   // g/dm²
      const drag = V => 0.5 * RHO * V * V * (f.area * f.cd0 + cdaX) + k * R.W * R.W / (0.5 * RHO * V * V * f.area);
      R.drag = drag;
      const fullS = rotorSet(mot, pp, 1, bat, 1, 0.9, extraW, rEsc);
      R.full = R.full || fullS; R.pushFull = fullS;
      R.staticThrust = fullS.T; R.twWing = fullS.T / R.W;
      if (type === 'wing') { R.tw = R.twWing; R.iMaxMotor = fullS.im; R.iMaxTotal = fullS.itot; R.tipMach = fullS.tip / SOUND; R.maxThrustG = fullS.T / G * 1000; R.batC = fullS.itot / bat.ah; }
      const thrust = (u, V, soc = 0.9) => { const s = rotorSet(mot, pp, 1, bat, u, soc, extraW, rEsc); const vp = s.rpm / 60 * pp.p * IN * 1.15; const j = vp > 0 ? V / vp : 1; return { T: s.T * Math.max(-0.1, 1 - j), itot: (s.itot - extraW / s.vb) * Math.max(0.3, 1 - 0.45 * j) + extraW / s.vb, vb: s.vb, j }; };
      R.thrust = thrust;
      const level = (V, soc = 0.9) => { const D = drag(V); if (thrust(1, V, soc).T < D) return null; let lo = 0, hi = 1; for (let i = 0; i < 22; i++) { const u = (lo + hi) / 2; if (thrust(u, V, soc).T < D) lo = u; else hi = u; } const t = thrust(hi, V, soc); return { u: hi, ...t, D }; };
      // scan speeds
      let best = null, bestR = null, vmax = 0;
      for (let V = R.vs * 1.15; V < 60; V += 0.5) { const l = level(V); if (!l) { if (V > R.vs * 1.5) break; continue; } vmax = V; const P = l.itot * l.vb; if (!best || P < best.P) best = { V, P, ...l }; if (!bestR || P / V < bestR.PV) bestR = { V, P, PV: P / V, ...l }; }
      R.cruise = bestR; R.loiter = best; R.vmaxWing = vmax;
      if (vt) R.vmax = vmax;
      if (type === 'wing') R.vmax = vmax;
      if (bestR) {
        const Vc = Math.min(vmax, Math.max(bestR.V * 1.2, R.vs * 1.45)); R.vCruise = Vc;
        R.cruiseTime = endurance(bat, soc => { const l = level(Vc, soc); return l && l.u < 0.99 ? l : null; });
        R.range = R.cruiseTime * Vc; R.cruiseNow = level(Vc);
        R.climb = (thrust(1, Vc * 0.9).T - drag(Vc * 0.9)) * Vc * 0.9 / R.W;
      }
      // static margin
      const cgFrac = R.cg[0] / f.mac; R.cgFrac = cgFrac; R.sm = f.np - cgFrac;
      if (R.sm < 0) issue(b.fc && b.fc.gyro && R.sm > -0.06 ? 'warn' : 'bad', `CG at ${(cgFrac * 100).toFixed(0)} % MAC is behind the neutral point (${(f.np * 100).toFixed(0)} %): static margin ${(R.sm * 100).toFixed(0)} %. The nose pitches up on its own${b.fc && b.fc.gyro ? ' — the FC may just catch it' : ' — it will loop into the ground'}.`, 'Move the battery forward.', 'sm');
      else if (cgFrac < f.cgRange[0] - 0.04) issue('warn', `Nose-heavy: CG at ${(cgFrac * 100).toFixed(0)} % MAC (aim ${(f.cgRange[0] * 100).toFixed(0)}–${(f.cgRange[1] * 100).toFixed(0)} %). It flies but needs a lot of up-elevator, lands fast and can't flare.`, 'Move the battery back.', 'sm');
      else if (cgFrac > f.cgRange[1] + 0.02) issue('warn', `Tail-heavy: CG at ${(cgFrac * 100).toFixed(0)} % MAC (aim ${(f.cgRange[0] * 100).toFixed(0)}–${(f.cgRange[1] * 100).toFixed(0)} %). Twitchy in pitch and prone to snap stalls.`, 'Move the battery forward.', 'sm');
      if (R.twWing < (vt ? 0.25 : 0.3)) issue(R.twWing < 0.18 ? 'bad' : 'warn', `Static thrust is only ${(R.twWing * 100).toFixed(0)} % of weight${R.twWing < 0.18 ? ': it will not climb out of a hand launch' : ': slow, shallow climbs'}.`, 'Bigger prop / more KV / more cells.', 'tw');
      if (!bestR) issue('bad', `It cannot hold level flight: drag at every speed above stall (${R.vs.toFixed(1)} m/s) is more than the thrust.`, '', 'tw');
      if (R.vs > 13 && type === 'wing') issue('warn', `Stall speed ${R.vs.toFixed(1)} m/s (${(R.vs * 3.6).toFixed(0)} km/h) — too fast to hand-launch safely. Wing loading ${R.wingLoad.toFixed(0)} g/dm².`);
      if (type === 'wing') {
        if (fullS.im > mot.imax) issue(fullS.im > mot.imax * 1.3 ? 'bad' : 'warn', `The motor pulls ${fullS.im.toFixed(1)} A static on this prop — rated ${mot.imax} A.`, 'Smaller prop.', 'motor_i');
        if (fullS.im > b.esc.cont) issue(fullS.im > b.esc.cont * 1.25 ? 'bad' : 'warn', `${fullS.im.toFixed(1)} A through a ${b.esc.cont} A ESC.`, '', 'esc_i');
        if (fullS.itot > bat.imax) issue(fullS.itot > bat.imax * 1.5 ? 'bad' : 'warn', `Full throttle draws ${fullS.itot.toFixed(0)} A; the pack is rated ${bat.imax.toFixed(0)} A.`, '', 'bat_i');
        R.unloadedRpm = mot.kv * bat.s * bat.ch.full;
        if (R.tipMach > 0.8) issue('warn', `Prop tips reach Mach ${R.tipMach.toFixed(2)}.`, '', 'mach');
      } else {
        if (fullS.im > mot.imax * 1.15) issue('warn', `The pusher pulls ${fullS.im.toFixed(1)} A at full throttle — rated ${mot.imax} A.`, '', 'motor_i');
      }
      if (vt) {
        // mission: 90 s of hover (take-off, transition, landing) then cruise
        const hoverA = R.hoverI || 0, hoverAh = hoverA * 90 / 3600;
        R.vtolMission = R.cruiseTime ? Math.max(0, R.cruiseTime * (1 - hoverAh / (bat.ah * 0.8))) + 90 : 0;
        R.mixedTime = R.vtolMission;
      }
    }
  }
  // overall flyable?
  R.ok = !R.issues.some(i => i.sev === 'bad');
  return R;
}

function sweepCapacity(type, b, prof) {
  const bat = b.battery; if (!bat) return null;
  const pts = [];
  const caps = bat.chem === 'liion' ? [1, 2, 3, 4, 5, 6] : [450, 650, 850, 1100, 1300, 1550, 1800, 2200, 3000, 4000, 5000, 6000, 8000, 10000, 12000, 16000, 22000];
  const f = b.frame, n = f.arms;
  for (const c of caps) {
    const nb = bat.chem === 'liion' ? { ...bat, ...battLike(bat, c) } : battLike(bat, c);
    // mass changes with the battery
    const W = (analyzeMassOnly(b) - bat.mass / 1000 + nb.mass / 1000) * G;
    const t = endurance(nb, soc => { const h = throttleFor(b.motor, b.prop, n, nb, W * prof, soc, 1.5, b.esc.r); return h && h.u < 0.99 ? h : null; });
    pts.push({ cap: nb.cap, t, mass: nb.mass, cur: Math.abs(nb.cap - bat.cap) < 1 });
  }
  return pts;
}
import { makeBattery } from './parts.js';
function battLike(bat, c) {
  if (bat.chem === 'liion') return makeBattery({ chem: 'liion', s: bat.s, cell: bat.cell, p: c });
  return makeBattery({ chem: bat.chem, s: bat.s, cap: c, c: bat.c });
}
function analyzeMassOnly(b) {
  let g = 0; const f = b.frame;
  const n = f.arms || 1;
  g += f.mass + (b.motor ? b.motor.mass * n : 0) + (b.prop ? b.prop.mass * n : 0) + (b.esc ? b.esc.mass * (b.esc.ch === 1 ? n : 1) : 0) + (b.fc ? b.fc.mass : 0) + (b.battery ? b.battery.mass : 0) + (b.rx ? b.rx.mass : 0) + (b.antenna ? b.antenna.mass : 0) + ['camera', 'gps', 'payload'].reduce((s, k) => s + (b[k] ? b[k].mass : 0), 0) + Math.round(f.mass * 0.08 + 8);
  return g / 1000;
}
export { buildSteps };
