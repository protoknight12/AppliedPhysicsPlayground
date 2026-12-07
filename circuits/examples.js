/* Circuit Lab — guided experiments. Each builds a circuit on the grid (1 unit = one grid square). */
(function (G) {
'use strict';
const CL = G.CL || (typeof require !== 'undefined' ? require('./sim.js') : null);
const { DEFS, Engine } = CL;

function autoLabel(parts) {
  const used = new Set(parts.map(p => p.label).filter(Boolean)), cnt = {};
  for (const p of parts) {
    if (p.label) continue;
    const pre = DEFS[p.type].prefix; let n = cnt[pre] || 1;
    while (used.has(pre + n)) n++;
    p.label = pre + n; used.add(p.label); cnt[pre] = n + 1;
  }
}

function builder() {
  const parts = [], wires = []; let id = 1;
  const add = (type, x, y, rot = 0, props = {}, extra = {}) => {
    const p = Object.assign({ id: 'p' + id++, type, x, y, rot, flip: false, props: Object.assign({}, DEFS[type].props, props) }, extra);
    parts.push(p); return p;
  };
  const pt = a => Array.isArray(a) && typeof a[0] === 'object' ? Engine.pinPos(a[0], a[1]) : a;
  // path through points; consecutive points must share x or y (L-routes otherwise, horizontal first)
  const path = (...pts) => {
    pts = pts.map(pt);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      if (x1 !== x2 && y1 !== y2) { wires.push({ id: 'w' + id++, x1, y1, x2, y2: y1 }); wires.push({ id: 'w' + id++, x1: x2, y1, x2, y2 }); }
      else if (x1 !== x2 || y1 !== y2) wires.push({ id: 'w' + id++, x1, y1, x2, y2 });
    }
  };
  return { parts, wires, add, path, done(meta) { autoLabel(parts); return Object.assign({ parts, wires }, meta); } };
}

const EX = [];
const ex = (id, title, sub, build) => EX.push({ id, title, sub, build });

ex('led', 'LED and its resistor', 'Ohm\'s law · forward voltage · burning an LED', () => {
  const b = builder();
  const bt = b.add('battery', 0, 4, 1, { chem: '9V' });
  const sw = b.add('switch', 4, 0, 0, { on: true });
  const r = b.add('resistor', 10, 0, 0, { R: 470 });
  const d = b.add('led', 14, 4, 1, { color: 'red' });
  const g = b.add('ground', 0, 8);
  b.path([bt, 0], [0, 0], [sw, 0]); b.path([sw, 1], [r, 0]); b.path([r, 1], [14, 0], [d, 0]); b.path([d, 1], [14, 6], [bt, 1]); b.path([bt, 1], [g, 0]);
  return b.done({ focus: r.id, scope: [[d.id, 'i']],
    goal: 'The LED drops ~1.9 V, so R1 sees 9 − 1.9 = 7.1 V and sets I = 7.1 V / 470 Ω ≈ 15 mA. Select R1 and slide it down: at 100 Ω the LED is overdriven, at 22 Ω it burns out in a fraction of a second. Repair it (select → Repair) and try a blue LED — its higher forward voltage leaves less for the resistor.' });
});

ex('short', 'Short circuit and fuses', 'Internal resistance · I²t · why fuses exist', () => {
  const b = builder();
  const bt = b.add('battery', 0, 5, 1, { chem: 'lead' });
  const f = b.add('fuse', 4, 0, 0, { I: 2, kind: 'fast' });
  const sw = b.add('switch', 10, 0, 0, { on: true });
  const la = b.add('lamp', 16, 5, 1, { V: 12, P: 5 });
  const sh = b.add('switch', 22, 5, 1, { on: false }, { label: 'SHORT' });
  const g = b.add('ground', 0, 9);
  b.path([bt, 0], [0, 0], [f, 0]); b.path([f, 1], [sw, 0]); b.path([sw, 1], [16, 0], [la, 0]);
  b.path([16, 0], [22, 0], [sh, 0]); b.path([sh, 1], [22, 7], [16, 7]); b.path([la, 1], [16, 7], [0, 7], [bt, 1]); b.path([0, 7], [g, 0]);
  return b.done({ focus: f.id, scope: [[f.id, 'i']],
    goal: 'The lamp draws 0.42 A through a 2 A fuse. Now close SHORT: the only thing left to limit the current is the battery\'s 15 mΩ internal resistance — hundreds of amps — and F1 blows within milliseconds. Repair F1, then delete it and bridge the gap with a plain wire before you short it again: this time the wire itself glows and melts.' });
});

ex('rc', 'RC charging', 'Time constant τ = RC · exponential charge and discharge', () => {
  const b = builder();
  const bt = b.add('battery', 0, 5, 1, { chem: '9V' });
  const sw = b.add('spdt', 6, 0, 2, { on: false });
  const r = b.add('resistor', 12, 0, 0, { R: 10000 });
  const c = b.add('ecap', 18, 5, 1, { C: 100e-6, Vmax: 16 });
  const vm = b.add('voltmeter', 24, 5, 1);
  const g = b.add('ground', 0, 9);
  b.path([bt, 0], [0, -1], [sw, 2]); b.path([sw, 1], [2, 1], [2, 7]);
  b.path([sw, 0], [r, 0]); b.path([r, 1], [18, 0], [c, 0]); b.path([18, 0], [24, 0], [vm, 0]);
  b.path([vm, 1], [24, 7], [18, 7]); b.path([c, 1], [18, 7], [0, 7], [bt, 1]); b.path([0, 7], [g, 0]);
  return b.done({ focus: c.id, scope: [[c.id, 'v'], [r.id, 'i']],
    goal: 'Flip SW1 to connect the 9 V battery through R1 = 10 kΩ. C1 = 100 µF charges with τ = RC = 1 s: 63 % after 1 s, 99 % after 5 s, while the current decays the same way. Flip it back to discharge. Change R or C and predict the new curve before you watch it.' });
});

ex('caps', 'Capacitor torture test', 'Voltage ratings · polarity · how capacitors fail', () => {
  const b = builder();
  const ps = b.add('supply', 0, 2, 0, { V: 12, Ilim: 2 });
  const c1 = b.add('ecap', 8, 2, 1, { C: 220e-6, Vmax: 16 });
  const c2 = b.add('capacitor', 13, 2, 1, { C: 100e-9, Vmax: 16 });
  const sw = b.add('switch', 18, 0, 1, { on: false }, { label: 'REVERSE' });
  const c3 = b.add('ecap', 18, 4, 3, { C: 47e-6, Vmax: 25 });
  const g = b.add('ground', 2, 8);
  b.path([ps, 0], [-2, -2], [18, -2]); b.path([ps, 1], [2, 6], [18, 6]);
  b.path([8, -2], [c1, 0]); b.path([c1, 1], [8, 6]); b.path([13, -2], [c2, 0]); b.path([c2, 1], [13, 6]);
  b.path([2, 6], [g, 0]);
  return b.done({ focus: c1.id, scope: [[c1.id, 'v'], [ps.id, 'i']],
    goal: 'C1 is a 16 V electrolytic on a 12 V supply. Select PS1 and raise the voltage slowly past 16 V: C1\'s leakage current climbs exponentially, the can heats and bulges, and somewhere near 20 V it vents with a bang. Push on to ~38 V and the 16 V ceramic C2 cracks — ceramics fail short, so watch the supply drop into current limit (CC). Then close REVERSE to put C3 in backwards.' });
});

ex('kick', 'Inductive kick and the flyback diode', 'v = L·di/dt · contact arcing · snubbing', () => {
  const b = builder();
  const bt = b.add('battery', 0, 4, 1, { chem: 'lead' });
  const sw = b.add('switch', 4, 0, 0, { on: true });
  const l = b.add('inductor', 10, 2, 1, { L: 1, R: 40, Imax: 0.5 });
  const s2 = b.add('switch', 16, 0, 0, { on: false }, { label: 'FLYBACK' });
  const d = b.add('diode', 18, 4, 3, { model: '1N4007' });
  const g = b.add('ground', 0, 8);
  b.path([bt, 0], [0, 0], [sw, 0]); b.path([sw, 1], [10, 0]); b.path([10, 0], [l, 0]); b.path([10, 0], [s2, 0]);
  b.path([s2, 1], [d, 1]); b.path([d, 0], [18, 6], [10, 6]); b.path([l, 1], [10, 6], [0, 6]); b.path([bt, 1], [g, 0]);
  return b.done({ focus: l.id, scope: [[l.id, 'v'], [l.id, 'i']],
    goal: 'A 1 H coil carries 0.3 A, storing ½LI² = 45 mJ. Open SW1: the current cannot stop instantly, so the coil drives its voltage to hundreds of volts until the switch gap breaks down and arcs (spark, and a spike on the scope). Close FLYBACK and repeat — the current now freewheels through D1 and decays with τ = L/R, and the spike is gone. Every relay and motor driver needs this diode.' });
});

ex('motor', 'Motor, back-EMF and stalling', 'Inrush · back-EMF · stall current · overspeed', () => {
  const b = builder();
  const bt = b.add('battery', 0, 4, 1, { chem: 'lead' });
  const f = b.add('fuse', 4, 0, 0, { I: 5, kind: 'slow' });
  const sw = b.add('switch', 10, 0, 0, { on: false });
  const am = b.add('ammeter', 16, 0, 0);
  const m = b.add('motor', 22, 4, 1, { V: 12, rpm: 6000, Is: 3, rotor: 'fan' });
  const g = b.add('ground', 0, 9);
  b.path([bt, 0], [0, 0], [f, 0]); b.path([f, 1], [sw, 0]); b.path([sw, 1], [am, 0]); b.path([am, 1], [22, 0], [m, 0]);
  b.path([m, 1], [22, 7], [0, 7]); b.path([bt, 1], [0, 7]); b.path([0, 7], [g, 0]);
  return b.done({ focus: m.id, scope: [[m.id, 'i'], [m.id, 'w']],
    goal: 'Close SW1. At standstill there is no back-EMF, so the motor draws its 3 A stall current; as it spins up, E = kω rises and the current falls to under 1 A. Now tick "Jam the rotor": the current returns to 3 A and stays there — the 5 A fuse is happy, the winding is not. Repair it and set its rated voltage to 3 V: on 12 V it runs at 4× its design speed until the fan flies apart.' });
});

ex('bjt', 'Transistor as a switch', 'Base current · saturation · current gain β', () => {
  const b = builder();
  const bt = b.add('battery', 0, 6, 1, { chem: '9V' });
  const r1 = b.add('resistor', 7, 7, 0, { R: 10000 });
  const r2 = b.add('resistor', 8, 0, 0, { R: 470 });
  const d = b.add('led', 14, 2, 1, { color: 'green' });
  const q = b.add('npn', 13, 7);
  const sw = b.add('logicsw', 1, 7);
  const g = b.add('ground', 0, 12);
  b.path([bt, 0], [0, 0], [r2, 0]); b.path([r2, 1], [14, 0], [d, 0]); b.path([d, 1], [q, 1]);
  b.path([sw, 0], [r1, 0]); b.path([r1, 1], [q, 0]); b.path([q, 2], [14, 10], [0, 10]); b.path([bt, 1], [0, 10]); b.path([0, 10], [g, 0]);
  return b.done({ focus: q.id, scope: [[q.id, 'ic'], [q.id, 'ib']],
    goal: 'Toggle IN1. About 0.4 mA flows into the base and Q1 saturates: V_CE drops to ~0.1 V and the LED gets (9 − 2.7 − 0.1)/470 ≈ 13 mA through R2 — far less than β × I_B, because the collector circuit, not the transistor, now limits the current. Raise R1 to 1 MΩ and watch Q1 leave saturation and enter the active region, where I_C ≈ β·I_B.' });
});

ex('pwm', 'PWM motor speed control', 'MOSFET switching · duty cycle · freewheeling', () => {
  const b = builder();
  const bt = b.add('battery', 0, 4, 1, { chem: 'lead' });
  const m = b.add('motor', 14, 4, 1, { V: 12, rpm: 6000, Is: 3, rotor: 'flywheel' });
  const sw = b.add('switch', 16, 0, 0, { on: true }, { label: 'FLYBACK' });
  const d = b.add('diode', 18, 4, 3, { model: '1N5819' });
  const q = b.add('nmos', 13, 10, 0, { BV: 30 });
  const ck = b.add('clock', 4, 10, 0, { f: 200, duty: 0.3 });
  const r = b.add('resistor', 8, 10, 0, { R: 100 });
  const g = b.add('ground', 0, 15);
  b.path([bt, 0], [0, 0], [14, 0]); b.path([14, 0], [m, 0]); b.path([m, 1], [q, 1]);
  b.path([sw, 1], [d, 1]); b.path([d, 0], [18, 7], [14, 7]);
  b.path([ck, 0], [r, 0]); b.path([r, 1], [q, 0]); b.path([q, 2], [14, 13], [0, 13]); b.path([bt, 1], [0, 13]); b.path([0, 13], [g, 0]);
  return b.done({ focus: m.id, scope: [[q.id, 'vds'], [m.id, 'i']],
    goal: 'CLK1 switches Q1 on and off 200 times a second. The motor responds to the average voltage, duty × 12 V: select CLK1 and change the duty cycle from 30 % to 80 % and watch the speed follow. While Q1 is off, the motor\'s inductance keeps its current flowing through D1. Open FLYBACK and look at V_DS on the scope: every turn-off now slams the MOSFET into avalanche.' });
});

ex('adder', 'Half adder', 'Binary addition from XOR and AND', () => {
  const b = builder();
  const a = b.add('logicsw', 0, 0, 0, {}, { label: 'A' });
  const bb = b.add('logicsw', 0, 4, 0, {}, { label: 'B' });
  const x = b.add('xor', 10, 1);
  const n = b.add('and', 10, 8);
  const s = b.add('probe', 17, 1, 0, {}, { label: 'SUM' });
  const c = b.add('probe', 17, 8, 0, {}, { label: 'CARRY' });
  b.path([a, 0], [x, 0]); b.path([4, 0], [4, 7], [n, 0]);
  b.path([bb, 0], [5, 4], [5, 2], [x, 1]); b.path([5, 4], [5, 9], [n, 1]);
  b.path([x, 2], [s, 0]); b.path([n, 2], [c, 0]);
  return b.done({ focus: x.id,
    goal: 'Click A and B to set the inputs. SUM = A XOR B and CARRY = A AND B: 1 + 1 = 10 in binary. Chain two half adders and an OR gate and you have a full adder — the building block of every CPU\'s arithmetic unit.' });
});

ex('latch', 'SR latch — one bit of memory', 'Feedback · state · the forbidden input', () => {
  const b = builder();
  const s = b.add('logicsw', 0, 0, 0, {}, { label: 'RESET' });
  const r = b.add('logicsw', 0, 10, 0, {}, { label: 'SET' });
  const u1 = b.add('nor', 8, 1, 0, {}, { st: { _init: true, T: 25, out: false } });
  const u2 = b.add('nor', 8, 9, 0, {}, { st: { _init: true, T: 25, out: true } });
  const q = b.add('probe', 17, 1, 0, {}, { label: 'Q' });
  const qn = b.add('probe', 17, 9, 0, {}, { label: 'Q̄' });
  b.path([s, 0], [u1, 0]); b.path([r, 0], [u2, 1]);
  b.path([u1, 2], [13, 1], [13, 4], [3, 4], [3, 8], [u2, 0]);
  b.path([u2, 2], [14, 9], [14, 6], [4, 6], [4, 2], [u1, 1]);
  b.path([13, 1], [q, 0]); b.path([14, 9], [qn, 0]);
  return b.done({ focus: u1.id,
    goal: 'Pulse SET (on, then off): Q goes to 1 and STAYS there — the two NOR gates hold each other in place. Pulse RESET to clear it. Now set both SET and RESET to 1 and release them at the same time: both gates try to switch at once and the latch oscillates — the "forbidden" input, and a real race condition.' });
});

ex('counter', '4-bit binary counter', 'D flip-flops · frequency division · ripple carry', () => {
  const b = builder();
  const ck = b.add('clock', 0, 0, 0, { f: 2 });
  const F = [8, 18, 28, 38].map(x => b.add('dff', x, 0));
  const ds = b.add('hexdisp', 50, 10);
  b.path([ck, 0], [3, 0], [3, 1], [F[0], 1]);
  F.forEach((f, i) => {
    const x = f.x;
    b.path([f, 3], [x + 4, 1], [x + 4, -3], [x - 4, -3], [x - 4, -1], [f, 0]);
    if (i < 3) b.path([x + 4, 1], [F[i + 1], 1]);
    b.path([f, 2], [x + 5, -1], [x + 5, 7 + 2 * i], [ds, i]);
  });
  return b.done({ focus: ds.id,
    goal: 'Each flip-flop has Q̄ fed back to D, so it toggles on every rising clock edge — dividing the frequency by 2. Clocking each stage from the previous one\'s Q̄ makes a ripple counter: the display counts 0, 1, 2 … F and wraps. Speed the clock up to 50 Hz and slow the simulation to 0.01× to see the carry ripple through the stages.' });
});

ex('meters', 'Using meters correctly', 'Series vs parallel · voltage divider · the classic mistake', () => {
  const b = builder();
  const bt = b.add('battery', 0, 4, 1, { chem: 'lead' });
  const am = b.add('ammeter', 6, 0);
  const r1 = b.add('resistor', 12, 0, 0, { R: 1000 });
  const r2 = b.add('resistor', 18, 4, 1, { R: 2000 });
  const vm = b.add('voltmeter', 24, 4, 1);
  const sw = b.add('switch', -6, 3, 1, { on: false }, { label: 'OOPS' });
  const am2 = b.add('ammeter', -6, 7, 1);
  const g = b.add('ground', 0, 10);
  b.path([bt, 0], [0, 0], [am, 0]); b.path([am, 1], [r1, 0]); b.path([r1, 1], [18, 0], [r2, 0]); b.path([18, 0], [24, 0], [vm, 0]);
  b.path([vm, 1], [24, 8], [18, 8]); b.path([r2, 1], [18, 8], [0, 8], [bt, 1]); b.path([0, 8], [g, 0]);
  b.path([0, 0], [-6, 0], [sw, 0]); b.path([sw, 1], [am2, 0]); b.path([am2, 1], [-6, 10], [g, 0]);
  return b.done({ focus: vm.id,
    goal: 'AM1 is in series, so the whole 4.2 mA flows through it; VM1 is in parallel with R2 and reads the divider output 12.6 × 2k/3k = 8.4 V. Now close OOPS: AM2 is an ammeter wired straight across the battery. Its 10 mΩ shunt is a short circuit — the meter\'s internal fuse blows instantly.' });
});

ex('blank', 'Empty bench', 'Start from scratch', () => { const b = builder(); b.add('ground', 0, 6); return b.done({ goal: 'Pick parts from the left, click to place them (R rotates), and drag from any pin to draw a wire. Every circuit needs a source and a closed loop.' }); });

const api = { EX, autoLabel };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else G.CLX = api;
})(typeof window !== 'undefined' ? window : globalThis);
