/* Circuit Lab — simulation engine.
   Modified nodal analysis on the nets formed by ideal wires, Newton–Raphson for the nonlinear parts
   (junctions, transistors, breakdown, leakage), trapezoidal companion models for C and L (backward Euler
   for two steps after every switching event), lumped thermal models and failure modes for every part.
   No DOM access: runs in the browser or in Node for testing. Exposes window.CL (or module.exports). */
(function (G) {
'use strict';
const VT = 0.025852, GMIN = 1e-9, TAMB = 25, GND = -1, VCC = 5;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

// ---------- number formatting / parsing ----------
const PFX = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
function eng(x, u = '', d = 3) {
  if (!isFinite(x)) return '—';
  if (x === 0) return '0 ' + u;
  const a = Math.abs(x);
  for (const [m, s] of PFX) if (a >= m * 0.9995) { const v = x / m; return (+v.toPrecision(d)).toString() + ' ' + s + u; }
  return (+(x / 1e-12).toPrecision(d)) + ' p' + u;
}
function parseEng(s) {
  if (typeof s === 'number') return s;
  s = String(s).trim().replace(/,/g, '.').replace(/\s+/g, '').replace(/(Ω|ohm|ohms|V|A|F|H|W|Hz|s)$/i, '');
  const m = s.match(/^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)([TGMkKmuµnp]?)$/);
  if (!m) return NaN;
  const k = { T: 1e12, G: 1e9, M: 1e6, k: 1e3, K: 1e3, '': 1, m: 1e-3, u: 1e-6, 'µ': 1e-6, n: 1e-9, p: 1e-12 }[m[2]];
  return parseFloat(m[1]) * k;
}

// ---------- device equations ----------
// limited exponential: exact up to e^30, linear continuation above (keeps Newton finite)
// (the knee amax is chosen per device so the linear part only starts at ~kA currents)
function lexp(a, amax = 30) { return a < amax ? Math.exp(a) : Math.exp(amax) * (1 + a - amax); }
function dlexp(a, amax = 30) { return a < amax ? Math.exp(a) : Math.exp(amax); }
// pn junction with optional reverse breakdown: returns [i, di/dv]
function junction(v, Is, nVt, BV, nbd) {
  const am = Math.log(1e3 / Is);
  let i = Is * (lexp(v / nVt, am) - 1), g = Is * dlexp(v / nVt, am) / nVt;
  if (BV) { const a = (-v - BV) / nbd; i -= Is * 10 * lexp(a); g += Is * 10 * dlexp(a) / nbd; }
  return [i, g + GMIN];
}
// SPICE pnjlim: limit the change of a junction voltage between Newton iterations
function pnjlim(vnew, vold, nVt, vcrit) {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * nVt) {
    if (vold > 0) { const arg = 1 + (vnew - vold) / nVt; vnew = arg > 0 ? vold + nVt * Math.log(arg) : vcrit; }
    else vnew = nVt * Math.log(Math.max(vnew / nVt, 1e-30));
  }
  return vnew;
}
// symmetric gas-gap / avalanche breakdown: ~1 mA at ±BV, grows e-fold every m volts
function gap(v, BV, m) {
  const a = (v - BV) / m, b = (-v - BV) / m;
  return [1e-3 * (lexp(a) - lexp(b)), 1e-3 * (dlexp(a) + dlexp(b)) / m];
}
// exact first-order thermal update: steady state Tss = Tamb + P·Rth, time constant tau
function heat(st, P, dt, Rth, tau) { const Tss = TAMB + P * Rth; st.T += (Tss - st.T) * (1 - Math.exp(-dt / tau)); }

// ---------- part catalogue ----------
const DEFS = {};
const L2 = [[-2, 0], [2, 0]];
function def(type, d) { d.type = type; d.pinNames = d.pinNames || d.pins.map((_, i) => 'pin ' + (i + 1)); DEFS[type] = d; }
const I2 = p => p.pinI[0];               // current through a two-terminal part, pin 1 → pin 2
const V2 = p => p.pinV[0] - p.pinV[1];   // voltage across, pin 1 relative to pin 2
const pct = x => (100 * x).toFixed(0) + ' %';

// contacts (switch, button, relay, changeover): closed = 5 mΩ, open = air gap that strikes an arc near 350 V
function contact(s, a, b, closed, p, key) {
  if (closed) { s.g(a, b, 200); return; }
  const v = s.v(a) - s.v(b), lim = p._lim || (p._lim = {});
  let vl = v; const vo = lim[key] ?? 0;
  if (Math.abs(vl) > 380 && Math.abs(vl - vo) > 20) vl = vo + clamp(vl - vo, -60, 60);
  lim[key] = vl; if (vl !== v) s.limited();
  const [i, g] = gap(vl, 350, 12);
  s.g(a, b, g + 1e-9); s.i(a, b, i - g * vl);
}
function arcCheck(p, ctx, I, closed, label) {
  const st = p.st, arcing = !closed && Math.abs(I) > 5e-3;
  if (arcing && !st.arc) ctx.emit('arc', p, `${label}: the contacts opened on an inductive current and an arc struck across the gap at ~350 V. The coil's stored energy ½LI² is being dumped into the spark — add a flyback diode.`);
  st.arc = arcing; st.arcI = arcing ? Math.abs(I) : 0;
  if (arcing) { st.wear = (st.wear || 0) + Math.abs(I) * 350 * ctx.dt; }
}

def('ground', {
  name: 'Ground', group: 'Sources', prefix: 'GND', pins: [[0, 0]], pinNames: ['0 V'], bbox: [-1, 0, 1, 1.5], noLabel: true,
  props: {}, meta: [],
  learn: 'The reference node. Every voltage in the lab is measured from here (0 V). Logic gates, logic switches and clocks are powered from an internal 5 V rail referenced to ground. With no ground placed, the negative terminal of the first source is used.',
  stamp() {}, post() {},
});

const CHEM = {
  AA: { name: 'AA alkaline 1.5 V', V: 1.5, r: 0.15, Ah: 2.5, Rth: 8, tau: 60, Tfail: 95, fail: 'vent' },
  '9V': { name: '9 V alkaline', V: 9, r: 1.7, Ah: 0.5, Rth: 4, tau: 50, Tfail: 95, fail: 'vent' },
  coin: { name: 'CR2032 coin 3 V', V: 3, r: 15, Ah: 0.22, Rth: 30, tau: 20, Tfail: 95, fail: 'vent' },
  li: { name: 'Li-ion 18650 3.7 V', V: 3.7, r: 0.04, Ah: 3, Rth: 4, tau: 40, Tfail: 150, fail: 'fire' },
  lead: { name: 'Lead-acid 12 V', V: 12.6, r: 0.015, Ah: 7, Rth: 1, tau: 400, Tfail: 80, fail: 'vent' },
};
def('battery', {
  name: 'Battery', group: 'Sources', prefix: 'BT', pins: L2, pinNames: ['+', '−'], bbox: [-1.7, -0.9, 1.7, 0.9],
  props: { chem: '9V' }, meta: [{ k: 'chem', label: 'Chemistry', opts: Object.entries(CHEM).map(([k, c]) => [k, c.name]) }],
  learn: 'A real cell is an EMF in series with an internal resistance r. The terminal voltage sags by I·r under load, and a short circuit delivers I = EMF / r — about 5 A from a 9 V block, 90 A from a Li-ion cell and over 800 A from a lead-acid battery, all of it heating r. Li-ion cells above ~150 °C go into thermal runaway.',
  init(p) { p.st.soc = 1; },
  emf(p) { const c = CHEM[p.props.chem], s = p.st.soc; return c.V * (s > 0.1 ? 0.88 + 0.12 * s : 0.88 * s / 0.1); },
  stamp(p, s) {
    const c = CHEM[p.props.chem], r = p.st.broken ? 1e6 : c.r;
    s.g(0, 1, 1 / r); s.i(1, 0, this.emf(p) / r);
  },
  post(p, ctx) {
    const c = CHEM[p.props.chem], I = -I2(p), st = p.st; // I = current delivered out of +
    st.P = I * I * c.r; heat(st, st.P, ctx.dt, c.Rth, c.tau);
    st.soc = clamp(st.soc - I * ctx.dt / (c.Ah * 3600), 0, 1);
    if (!st.broken && st.T > c.Tfail) {
      st.broken = c.fail; ctx.dirty = true;
      ctx.emit(c.fail === 'fire' ? 'fire' : 'vent', p, c.fail === 'fire'
        ? `${p.label} went into thermal runaway at ${st.T.toFixed(0)} °C: ${I.toFixed(0)} A through its ${c.r * 1000} mΩ internal resistance is ${eng(st.P, 'W')} of heat inside the cell. The separator melted, the cell shorted internally and vented flame.`
        : `${p.label} overheated (${st.T.toFixed(0)} °C) and vented electrolyte: ${I.toFixed(1)} A through its ${eng(c.r, 'Ω')} internal resistance is ${eng(st.P, 'W')} of heat inside the cell.`);
    }
  },
  info(p) { const c = CHEM[p.props.chem], I = -I2(p), E = this.emf(p); return [['EMF', eng(E, 'V')], ['Terminal V', eng(V2(p), 'V')], ['Current out', eng(I, 'A')], ['Internal r', eng(c.r, 'Ω')], ['Heat in r', eng(p.st.P || 0, 'W')], ['Charge left', pct(p.st.soc)]]; },
  explain(p) { const c = CHEM[p.props.chem], I = -I2(p), E = this.emf(p); return `V<sub>term</sub> = EMF − I·r = ${E.toFixed(2)} − ${I.toFixed(3)} × ${c.r} = <b>${(E - I * c.r).toFixed(2)} V</b><br>Short-circuit current EMF / r = <b>${eng(E / c.r, 'A')}</b>`; },
});

def('supply', {
  name: 'Lab supply', group: 'Sources', prefix: 'PS', pins: L2, pinNames: ['+', '−'], bbox: [-1.8, -2.4, 1.8, 0.9],
  props: { V: 5, Ilim: 1 }, meta: [{ k: 'V', label: 'Voltage', unit: 'V', min: 0, max: 40, step: 0.1 }, { k: 'Ilim', label: 'Current limit', unit: 'A', min: 0.01, max: 5, step: 0.01 }],
  learn: 'A bench power supply regulates its output voltage (CV mode) until the load asks for more than the current limit, then it regulates current instead (CC mode) and the voltage drops. Setting a low current limit before powering a new circuit is how engineers keep their parts alive.',
  nonlinear: true,
  // piecewise-linear CV / CC: the mode is kept from the last step and corrected by check() if the solution contradicts it
  stamp(p, s) {
    const { V, Ilim } = p.props, m = p.st.mode || 0;
    if (m === 0) { s.g(0, 1, 100); s.i(1, 0, 100 * V); } else { s.g(0, 1, 1e-6); s.i(1, 0, m * Ilim); }
  },
  check(p) {
    const { V, Ilim } = p.props, m = p.st.mode || 0, v = V2(p), I = -I2(p), icv = 100 * (V - v);
    let n = m;
    if (m === 0) n = I > Ilim * 1.0001 ? 1 : I < -Ilim * 1.0001 ? -1 : 0;
    else if (m === 1 && icv < Ilim) n = 0;
    else if (m === -1 && icv > -Ilim) n = 0;
    if (n === m) return true;
    p.st.mode = n; return false;
  },
  post(p) { p.st.P = -I2(p) * V2(p); },
  info(p) { return [['Mode', p.st.mode ? 'CC — current limited' : 'CV — voltage regulated'], ['Output', eng(V2(p), 'V')], ['Current', eng(-I2(p), 'A')], ['Power', eng(p.st.P || 0, 'W')]]; },
  explain(p) { return p.st.mode ? `Load wants more than ${eng(p.props.Ilim, 'A')}: the supply holds I = ${eng(p.props.Ilim, 'A')} and lets the voltage fall to <b>${eng(V2(p), 'V')}</b>.` : `Regulating ${eng(p.props.V, 'V')}; load draws <b>${eng(-I2(p), 'A')}</b> (limit ${eng(p.props.Ilim, 'A')}).`; },
});

def('acsrc', {
  name: 'AC source', group: 'Sources', prefix: 'AC', pins: L2, pinNames: ['~', 'ref'], bbox: [-1.3, -1.3, 1.3, 1.3],
  props: { Vpk: 5, f: 50, wave: 'sine', off: 0, r: 50 },
  meta: [{ k: 'Vpk', label: 'Amplitude (peak)', unit: 'V', min: 0, max: 400, step: 0.1 }, { k: 'f', label: 'Frequency', unit: 'Hz', min: 0.1, max: 2000, log: true }, { k: 'wave', label: 'Waveform', opts: [['sine', 'Sine'], ['square', 'Square'], ['tri', 'Triangle']] }, { k: 'off', label: 'DC offset', unit: 'V', min: -20, max: 20, step: 0.1 }, { k: 'r', label: 'Source resistance', unit: 'Ω', min: 0.01, max: 1000, log: true }],
  learn: 'A sinusoidal (or square / triangle) voltage source with an output resistance. Mains is 230 V rms = 325 V peak at 50 Hz; a function generator has a 50 Ω output. Reactances depend on frequency: X<sub>C</sub> = 1/(2πfC), X<sub>L</sub> = 2πfL.',
  val(p, t) { const { Vpk, f, wave, off } = p.props, ph = (t * f) % 1; return off + Vpk * (wave === 'square' ? (ph < 0.5 ? 1 : -1) : wave === 'tri' ? (ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph) : Math.sin(2 * Math.PI * ph)); },
  stamp(p, s, ctx) { const r = p.props.r; s.g(0, 1, 1 / r); s.i(1, 0, this.val(p, ctx.t) / r); },
  post(p) { p.st.P = -I2(p) * V2(p); },
  info(p) { return [['EMF now', eng(this.val(p, p.st.t || 0), 'V')], ['Terminal V', eng(V2(p), 'V')], ['Current', eng(-I2(p), 'A')], ['V rms (sine)', eng(p.props.Vpk / Math.SQRT2, 'V')]]; },
  explain(p) { return `v(t) = ${p.props.off ? p.props.off + ' + ' : ''}${p.props.Vpk} · ${p.props.wave === 'sine' ? 'sin' : p.props.wave}(2π · ${p.props.f} Hz · t), source resistance ${eng(p.props.r, 'Ω')}`; },
});

def('resistor', {
  name: 'Resistor', group: 'Passive', prefix: 'R', pins: L2, bbox: [-1.4, -0.55, 1.4, 0.55],
  props: { R: 1000, Pmax: 0.25 },
  meta: [{ k: 'R', label: 'Resistance', unit: 'Ω', min: 0.1, max: 1e7, log: true }, { k: 'Pmax', label: 'Power rating', unit: 'W', opts: [[0.125, '⅛ W'], [0.25, '¼ W'], [0.5, '½ W'], [1, '1 W'], [2, '2 W'], [5, '5 W'], [10, '10 W']] }],
  learn: 'Ohm\'s law V = I·R, and every watt it dissipates (P = I²R = V²/R) turns into heat. A ¼ W resistor runs ~100 °C above ambient at its rating; at several times its rating it scorches, smokes and finally burns open. The colour bands encode the value: two significant digits, a multiplier and a tolerance band.',
  stamp(p, s) { s.g(0, 1, p.st.broken ? 1e-9 : 1 / Math.max(p.props.R, 1e-3)); },
  post(p, ctx) {
    const st = p.st, I = I2(p), Pm = +p.props.Pmax; st.P = p.st.broken ? 0 : I * I * p.props.R;
    heat(st, st.P, ctx.dt, 100 / Pm, 2 + 6 * Math.sqrt(Pm));
    if (!st.broken && st.T > 360) { st.broken = 'burnt'; ctx.dirty = true; ctx.emit('burn', p, `${p.label} (${eng(p.props.R, 'Ω')}, ${Pm} W) burnt open: it was dissipating ${eng(st.P, 'W')} — ${(st.P / Pm).toFixed(1)}× its rating. Choose R so that I²R stays below the rating, or use a bigger resistor.`); }
  },
  info(p) { const I = I2(p); return [['Voltage', eng(V2(p), 'V')], ['Current', eng(I, 'A')], ['Power', eng(p.st.P || 0, 'W') + ' (' + pct((p.st.P || 0) / p.props.Pmax) + ' of rating)'], ['Body temp', (p.st.T).toFixed(0) + ' °C']]; },
  explain(p) { const I = I2(p); return `V = I·R = ${eng(I, 'A')} × ${eng(p.props.R, 'Ω')} = <b>${eng(I * p.props.R, 'V')}</b><br>P = I²R = <b>${eng(I * I * p.props.R, 'W')}</b> (rating ${p.props.Pmax} W)`; },
});

def('pot', {
  name: 'Potentiometer', group: 'Passive', prefix: 'RV', pins: [[-2, 0], [2, 0], [0, -2]], pinNames: ['end A', 'end B', 'wiper'], bbox: [-1.5, -1.2, 1.5, 0.8],
  props: { R: 10000, pos: 0.5, Pmax: 0.5 }, interact: 'knob',
  meta: [{ k: 'R', label: 'Track resistance', unit: 'Ω', min: 100, max: 1e6, log: true }, { k: 'pos', label: 'Wiper position', unit: '', min: 0, max: 1, step: 0.01 }],
  learn: 'A resistive track with a sliding contact: the wiper splits R into R·x and R·(1−x), so between the ends it is an adjustable voltage divider, and between one end and the wiper an adjustable resistor. Turning a pot used as a rheostat all the way down concentrates the whole current in a short piece of track — that is how they burn. Scroll over it to turn the knob.',
  stamp(p, s) { const { R, pos } = p.props, b = p.st.broken; s.g(0, 2, b ? 1e-9 : 1 / (R * pos + 0.5)); s.g(2, 1, b ? 1e-9 : 1 / (R * (1 - pos) + 0.5)); },
  post(p, ctx) {
    const st = p.st, { R, pos } = p.props, va = p.pinV[0], vb = p.pinV[1], vw = p.pinV[2];
    const ia = (va - vw) / (R * pos + 0.5), ib = (vw - vb) / (R * (1 - pos) + 0.5);
    st.P = st.broken ? 0 : ia * ia * (R * pos + 0.5) + ib * ib * (R * (1 - pos) + 0.5);
    // the hot spot: a rating is for power spread over the whole track; a short active piece runs hotter
    const pa = ia * ia * (R * pos + 0.5) / Math.max(pos, 0.04), pb = ib * ib * (R * (1 - pos) + 0.5) / Math.max(1 - pos, 0.04);
    heat(st, st.broken ? 0 : Math.max(pa, pb, st.P), ctx.dt, 120 / p.props.Pmax, 3);
    if (!st.broken && st.T > 330) { st.broken = 'burnt'; ctx.dirty = true; ctx.emit('burn', p, `${p.label}'s carbon track burnt through near the wiper (${eng(st.P, 'W')} in a ${p.props.Pmax} W pot). As a rheostat near one end, all the current flows through a few millimetres of track.`); }
  },
  info(p) { return [['A–wiper', eng(p.props.R * p.props.pos, 'Ω')], ['Wiper–B', eng(p.props.R * (1 - p.props.pos), 'Ω')], ['Wiper V', eng(p.pinV[2], 'V')], ['Power', eng(p.st.P || 0, 'W')]]; },
  explain(p) { const va = p.pinV[0], vb = p.pinV[1]; return `Unloaded divider: V<sub>w</sub> = V<sub>B</sub> + (V<sub>A</sub> − V<sub>B</sub>)(1 − x) = <b>${eng(vb + (va - vb) * (1 - p.props.pos), 'V')}</b> (x = ${p.props.pos.toFixed(2)})`; },
});

// companion models: BDF2 (Gear-2, L-stable, 2nd order), backward Euler for the first steps after a switching event
function capStamp(p, s, ctx, C) {
  const st = p.st;
  if (ctx.be) { const g = C / ctx.dt; s.g(0, 1, g); s.i(1, 0, g * st.v); }
  else { const k = C / ctx.dt; s.g(0, 1, 1.5 * k); s.i(1, 0, k * (2 * st.v - 0.5 * st.v1)); }
}
function capPost(st, v) { st.v1 = st.v; st.v = v; }
function indStamp(s, ctx, st, L, R, a, b) {
  if (ctx.be) { const g = 1 / (R + L / ctx.dt); s.g(a, b, g); s.i(a, b, g * (L / ctx.dt) * st.i); }
  else { const g = 1 / (R + 1.5 * L / ctx.dt); s.g(a, b, g); s.i(a, b, g * (L / ctx.dt) * (2 * st.i - 0.5 * st.i1)); }
}
function indPost(st, i) { st.i1 = st.i; st.i = i; }
def('capacitor', {
  name: 'Ceramic capacitor', group: 'Passive', prefix: 'C', pins: L2, bbox: [-0.9, -1.1, 0.9, 0.9],
  props: { C: 100e-9, Vmax: 50 },
  meta: [{ k: 'C', label: 'Capacitance', unit: 'F', min: 1e-12, max: 1e-5, log: true }, { k: 'Vmax', label: 'Voltage rating', unit: 'V', opts: [[16, '16 V'], [50, '50 V'], [100, '100 V'], [250, '250 V'], [1000, '1 kV']] }],
  learn: 'Stores charge Q = C·V and energy ½CV². Current only flows while the voltage changes: i = C·dV/dt. Non-polarised. Ceramic dielectrics fail short when their voltage rating is exceeded by a wide margin — the crack becomes a low-resistance path that then overheats.',
  init(p) { p.st.v = 0; p.st.v1 = 0; p.st.i = 0; p.st.i1 = 0; },
  stamp(p, s, ctx) {
    if (p.st.broken === 'short') { s.g(0, 1, 1 / 0.3); return; }
    if (p.st.broken) { s.g(0, 1, 1e-9); return; }
    capStamp(p, s, ctx, p.props.C);
  },
  post(p, ctx) {
    const st = p.st, v = V2(p), I = I2(p); capPost(st, v); st.i = I;
    st.P = st.broken === 'short' ? I * I * 0.3 : 0; heat(st, st.P, ctx.dt, 60, 1.5);
    if (!st.broken && Math.abs(v) > 2.4 * p.props.Vmax) { st.broken = 'short'; ctx.dirty = true; ctx.emit('crack', p, `${p.label} cracked: ${eng(Math.abs(v), 'V')} across a ${p.props.Vmax} V ceramic punched through the dielectric. Ceramic capacitors fail SHORT — it is now a 0.3 Ω path.`); }
    if (st.broken === 'short' && st.T > 320) { st.broken = 'burnt'; ctx.dirty = true; ctx.emit('burn', p, `${p.label}'s shorted body overheated (${eng(st.P, 'W')}) and burnt open.`); }
  },
  info(p) { const v = V2(p), C = p.props.C; return [['Voltage', eng(v, 'V')], ['Current', eng(I2(p), 'A')], ['Charge Q', eng(C * v, 'C')], ['Energy', eng(0.5 * C * v * v, 'J')], ['Rating', p.props.Vmax + ' V']]; },
  explain(p) { const v = V2(p), C = p.props.C; return `Q = C·V = ${eng(C, 'F')} × ${eng(v, 'V')} = <b>${eng(C * v, 'C')}</b><br>i = C·dV/dt → dV/dt = <b>${eng(I2(p) / C, 'V/s')}</b>`; },
});
def('ecap', {
  name: 'Electrolytic capacitor', group: 'Passive', prefix: 'C', pins: L2, pinNames: ['+', '−'], bbox: [-1.2, -1.3, 1.2, 1.1],
  props: { C: 100e-6, Vmax: 16 }, nonlinear: true,
  meta: [{ k: 'C', label: 'Capacitance', unit: 'F', min: 1e-7, max: 0.1, log: true }, { k: 'Vmax', label: 'Voltage rating', unit: 'V', opts: [[6.3, '6.3 V'], [10, '10 V'], [16, '16 V'], [25, '25 V'], [35, '35 V'], [50, '50 V'], [63, '63 V'], [100, '100 V'], [400, '400 V']] }],
  learn: 'Huge capacitance from a nanometres-thin aluminium-oxide film, so it is polarised and voltage-limited. Overvoltage or reverse polarity breaks the oxide down: leakage current rises exponentially, boils the electrolyte, the can bulges and the scored vent on top bursts — loudly. The stripe marks the negative lead.',
  init(p) { p.st.v = 0; p.st.v1 = 0; p.st.i = 0; p.st.i1 = 0; },
  leak(p, v) { // returns [i, g] for the oxide leakage, + → −
    const Vr = p.props.Vmax, C = p.props.C, i0 = Math.min(3e-6 + 0.01 * C * Vr / 60, 1e-3); // ~0.01 CV per minute
    const af = (v - 1.12 * Vr) / (0.045 * Vr), ar = (-v - 1.2) / 0.35;
    const kf = 3e-3 * Math.sqrt(C / 1e-4), kr = 2e-4 * Math.sqrt(C / 1e-4);
    return [i0 * v / Vr + kf * lexp(af) - kr * lexp(ar), i0 / Vr + kf * dlexp(af) / (0.045 * Vr) + kr * dlexp(ar) / 0.35];
  },
  stamp(p, s, ctx) {
    const st = p.st;
    if (st.broken) { s.g(0, 1, 1e-9); return; }
    capStamp(p, s, ctx, p.props.C);
    const v = s.v(0) - s.v(1), lim = p._lim || (p._lim = { v: 0 });
    let vl = v; if (Math.abs(vl - lim.v) > 0.5 && (vl > p.props.Vmax || vl < -1)) { vl = lim.v + clamp(v - lim.v, -0.5 - 0.05 * Math.abs(lim.v), 0.5 + 0.05 * Math.abs(lim.v)); s.limited(); }
    lim.v = vl; const [i, g] = this.leak(p, vl); s.g(0, 1, g); s.i(0, 1, i - g * vl);
  },
  post(p, ctx) {
    const st = p.st, v = V2(p), I = I2(p);
    if (st.broken) { capPost(st, v); st.P = 0; heat(st, 0, ctx.dt, 25, 4); return; }
    const il = this.leak(p, v)[0], ic = I - il; capPost(st, v); st.i = ic;
    st.P = v * il + ic * ic * 0.15;               // oxide leakage + ESR ripple heating
    heat(st, st.P, ctx.dt, 35, 2.5);
    if (st.T > 80 && !st.bulge) { st.bulge = true; ctx.emit('warn', p, `${p.label} is getting hot (${st.T.toFixed(0)} °C) and the can is starting to bulge — ${v < 0 ? 'it is reverse-biased' : 'it is above its ' + p.props.Vmax + ' V rating'}.`); }
    if (st.T > 125) {
      st.broken = 'exploded'; ctx.dirty = true;
      ctx.emit('explode', p, `BANG — ${p.label} (${eng(p.props.C, 'F')}, ${p.props.Vmax} V) exploded. ${v < 0 ? `It was reverse-biased by ${eng(-v, 'V')}: the oxide only forms on the + foil, so reverse voltage strips it and the electrolyte conducts.` : `${eng(v, 'V')} is above its ${p.props.Vmax} V rating: the oxide dielectric broke down.`} Leakage of ${eng(Math.abs(il), 'A')} boiled the electrolyte until the vent burst.`);
    }
  },
  info(p) { const v = V2(p), C = p.props.C; return [['Voltage', eng(v, 'V') + (v < -0.5 ? '  REVERSED' : '')], ['Rating', p.props.Vmax + ' V'], ['Leakage', eng(p.st.broken ? 0 : this.leak(p, v)[0], 'A')], ['Energy', eng(0.5 * C * v * v, 'J')], ['Can temp', p.st.T.toFixed(0) + ' °C']]; },
  explain(p) { const v = V2(p), C = p.props.C; return `E = ½CV² = ½ × ${eng(C, 'F')} × (${v.toFixed(2)} V)² = <b>${eng(0.5 * C * v * v, 'J')}</b><br>Margin to rating: <b>${(100 * v / p.props.Vmax).toFixed(0)} %</b> of ${p.props.Vmax} V`; },
});

def('inductor', {
  name: 'Inductor', group: 'Passive', prefix: 'L', pins: L2, bbox: [-1.5, -0.8, 1.5, 0.5],
  props: { L: 0.1, R: 5, Imax: 1 },
  meta: [{ k: 'L', label: 'Inductance', unit: 'H', min: 1e-6, max: 10, log: true }, { k: 'R', label: 'Winding resistance', unit: 'Ω', min: 0.01, max: 1000, log: true }, { k: 'Imax', label: 'Current rating', unit: 'A', min: 0.05, max: 10, log: true }],
  learn: 'v = L·di/dt: an inductor resists changes in current and stores energy ½LI² in its magnetic field. Interrupt its current suddenly and di/dt is enormous, so the voltage spikes until something breaks down — the contacts arc or a transistor avalanches. A reverse-biased "flyback" diode across the coil gives the current somewhere to go.',
  init(p) { p.st.v = 0; p.st.v1 = 0; p.st.i = 0; p.st.i1 = 0; },
  stamp(p, s, ctx) {
    const st = p.st, { L, R } = p.props;
    if (st.broken) { s.g(0, 1, 1e-9); return; }
    indStamp(s, ctx, st, L, R, 0, 1);
  },
  post(p, ctx) {
    const st = p.st, I = I2(p); st.v = V2(p); indPost(st, st.broken ? 0 : I);
    st.P = I * I * p.props.R; heat(st, st.P, ctx.dt, 80 / (p.props.Imax ** 2 * p.props.R), 8);
    if (!st.broken && st.T > 200) { st.broken = 'burnt'; ctx.dirty = true; ctx.emit('burn', p, `${p.label}'s winding insulation burnt and the wire fused open (${eng(I, 'A')} in a coil rated ${p.props.Imax} A).`); }
  },
  info(p) { const I = I2(p), L = p.props.L; return [['Current', eng(I, 'A')], ['Voltage', eng(V2(p), 'V')], ['Stored energy', eng(0.5 * L * I * I, 'J')], ['Time const L/R', eng(L / p.props.R, 's')]]; },
  explain(p) { const I = I2(p), L = p.props.L, R = p.props.R; return `v = L·di/dt + iR → di/dt = <b>${eng((V2(p) - I * R) / L, 'A/s')}</b><br>E = ½LI² = <b>${eng(0.5 * L * I * I, 'J')}</b>`; },
});

def('fuse', {
  name: 'Fuse', group: 'Protection', prefix: 'F', pins: L2, bbox: [-1.4, -0.5, 1.4, 0.5],
  props: { I: 1, kind: 'fast' }, nonlinear: true,
  meta: [{ k: 'I', label: 'Rated current', unit: 'A', opts: [[0.1, '100 mA'], [0.25, '250 mA'], [0.5, '500 mA'], [1, '1 A'], [2, '2 A'], [3.15, '3.15 A'], [5, '5 A'], [10, '10 A']] }, { k: 'kind', label: 'Characteristic', opts: [['fast', 'Fast-acting (F)'], ['slow', 'Time-delay (T)']] }],
  learn: 'A calibrated wire that melts. Its heating goes as I², so it carries the rated current forever, blows in seconds at 2× and in milliseconds at 10×. A time-delay (T) fuse rides through inrush surges; a fast (F) fuse protects semiconductors. A fuse protects the wiring and the supply, not your LED.',
  stamp(p, s) {
    if (!p.st.broken) { s.g(0, 1, p.props.I / 0.08); return; }
    contact(s, 0, 1, false, p, 'g');
  },
  post(p, ctx) {
    const st = p.st, I = I2(p), In = +p.props.I, tau = p.props.kind === 'slow' ? 6 : 0.25;
    if (st.broken) { arcCheck(p, ctx, I, false, p.label); return; }
    st.th = (st.th || 0) + ((I / In) ** 2 - (st.th || 0)) * (1 - Math.exp(-ctx.dt / tau));
    st.T = TAMB + 60 * st.th; st.P = I * I * 0.08 / In;
    if (st.th > 2) { st.broken = 'blown'; ctx.dirty = true; ctx.emit('blow', p, `${p.label} (${eng(In, 'A')} ${p.props.kind === 'slow' ? 'T' : 'F'}) blew at ${eng(Math.abs(I), 'A')} — ${(Math.abs(I) / In).toFixed(1)}× its rating. The element's I²t reached its melting point. Find the fault before you replace it.`); }
  },
  info(p) { const I = I2(p), In = p.props.I, th = p.st.th || 0, k = Math.abs(I) / In, tau = p.props.kind === 'slow' ? 6 : 0.25; return [['Current', eng(I, 'A')], ['Load', pct(k) + ' of rating'], ['Element heat', pct(Math.min(1, th / 2))], ['Time to blow', p.st.broken ? 'blown' : k * k > 2 ? eng(-tau * Math.log(1 - (2 - th) / (k * k - th)), 's') : 'never']]; },
  explain(p) { const k = Math.abs(I2(p)) / p.props.I; return `Heating ∝ (I/I<sub>n</sub>)² = <b>${(k * k).toFixed(2)}</b>; it melts once the element reaches 2 (sustained I > 1.41·I<sub>n</sub>).`; },
});

// diodes ----------------------------------------------------------------
const DMOD = {
  '1N4148': { name: '1N4148 small-signal', Is: 2.5e-9, n: 1.75, BV: 100, Pmax: 0.5 },
  '1N4007': { name: '1N4007 rectifier', Is: 7e-9, n: 1.8, BV: 1000, Pmax: 3 },
  '1N5819': { name: '1N5819 Schottky', Is: 1e-5, n: 1.1, BV: 40, Pmax: 1.5 },
};
function diodeLike(p, s, Is, n, BV, nbd) {
  const nVt = n * VT, v = s.v(0) - s.v(1), lim = p._lim || (p._lim = { v: 0 });
  const vcrit = nVt * Math.log(nVt / (Math.SQRT2 * Is));
  let vl = pnjlim(v, lim.v, nVt, vcrit);
  if (BV && vl < -BV + 1) { const w = pnjlim(-vl - BV, -lim.v - BV, nbd, nbd * Math.log(nbd / (Math.SQRT2 * Is * 10))); vl = -(w + BV); }
  if (Math.abs(vl - v) > 1e-9) s.limited();
  lim.v = vl;
  const [i, g] = junction(vl, Is, nVt, BV, nbd);
  s.g(0, 1, g); s.i(0, 1, i - g * vl);
}
function diodePost(p, ctx, Pmax, failShort, what) {
  const st = p.st, I = I2(p); st.P = Math.abs(I * V2(p));
  heat(st, st.P, ctx.dt, 125 / Pmax, what === 'LED' ? 0.2 : 1.5);
  if (!st.broken && st.T > (what === 'LED' ? 150 : 200)) {
    st.broken = failShort ? 'short' : 'burnt'; ctx.dirty = true;
    return true;
  }
}
def('diode', {
  name: 'Diode', group: 'Semiconductors', prefix: 'D', pins: L2, pinNames: ['anode', 'cathode'], bbox: [-1.2, -0.5, 1.2, 0.5],
  props: { model: '1N4148' }, nonlinear: true,
  meta: [{ k: 'model', label: 'Type', opts: Object.entries(DMOD).map(([k, m]) => [k, m.name]) }],
  learn: 'The Shockley equation I = I<sub>s</sub>(e<sup>V/nV<sub>T</sub></sup> − 1): practically nothing flows until ~0.6 V (silicon) or ~0.3 V (Schottky), then the current rises tenfold every ~60·n mV. Reverse-biased it blocks until breakdown. Silicon diodes usually fail short. The band marks the cathode.',
  stamp(p, s) {
    if (p.st.broken) { s.g(0, 1, 1 / 0.05); return; }
    const m = DMOD[p.props.model]; diodeLike(p, s, m.Is, m.n, m.BV, 0.5);
  },
  post(p, ctx) {
    const m = DMOD[p.props.model];
    if (p.st.broken) { p.st.P = I2(p) ** 2 * 0.05; return; }
    if (diodePost(p, ctx, m.Pmax, true, 'diode')) ctx.emit('burn', p, `${p.label} (${m.name}) overheated at ${eng(p.st.P, 'W')} and failed SHORT — the junction melted into a conducting path. Diodes have current and power ratings too.`);
  },
  info(p) { const I = I2(p), v = V2(p); return [['Vf', eng(v, 'V')], ['Current', eng(I, 'A')], ['Power', eng(p.st.P || 0, 'W')], ['State', p.st.broken ? 'FAILED SHORT' : v > 0.3 ? 'forward, conducting' : v < -0.1 ? 'reverse, blocking' : 'off']]; },
  explain(p) { const m = DMOD[p.props.model], v = V2(p); return `I = I<sub>s</sub>(e<sup>V/nV<sub>T</sub></sup>−1) = ${eng(m.Is, 'A')} × (e<sup>${v.toFixed(3)}/${(m.n * VT).toFixed(4)}</sup> − 1) = <b>${eng(I2(p), 'A')}</b>`; },
});
def('zener', {
  name: 'Zener diode', group: 'Semiconductors', prefix: 'D', pins: L2, pinNames: ['anode', 'cathode'], bbox: [-1.2, -0.5, 1.2, 0.5],
  props: { Vz: 5.1, Pmax: 0.5 }, nonlinear: true,
  meta: [{ k: 'Vz', label: 'Zener voltage', unit: 'V', opts: [[3.3, '3.3 V'], [5.1, '5.1 V'], [6.2, '6.2 V'], [9.1, '9.1 V'], [12, '12 V'], [15, '15 V']] }, { k: 'Pmax', label: 'Power rating', unit: 'W', opts: [[0.5, '0.5 W'], [1.3, '1.3 W'], [5, '5 W']] }],
  learn: 'A diode made to break down at a precise reverse voltage. Fed through a series resistor it clamps the voltage across it to V<sub>Z</sub> — the simplest voltage regulator. The resistor must drop the rest of the supply and the zener must survive I<sub>Z</sub>·V<sub>Z</sub>.',
  stamp(p, s) { if (p.st.broken) { s.g(0, 1, 1 / 0.05); return; } diodeLike(p, s, 1e-12, 1.2, +p.props.Vz, 0.04); },
  post(p, ctx) { if (p.st.broken) return; if (diodePost(p, ctx, +p.props.Pmax, true, 'zener')) ctx.emit('burn', p, `${p.label} dissipated ${eng(p.st.P, 'W')} in breakdown (rated ${p.props.Pmax} W) and failed short. Increase the series resistor: I<sub>Z</sub> = (V<sub>in</sub> − V<sub>Z</sub>)/R.`); },
  info(p) { const v = V2(p); return [['Voltage', eng(v, 'V')], ['Current', eng(I2(p), 'A')], ['Power', eng(p.st.P || 0, 'W') + ' / ' + p.props.Pmax + ' W'], ['State', v < -p.props.Vz * 0.97 ? 'in breakdown — regulating' : v > 0.4 ? 'forward' : 'blocking']]; },
  explain(p) { return `In breakdown the voltage is pinned near V<sub>Z</sub> = ${p.props.Vz} V; P = V<sub>Z</sub>·I<sub>Z</sub> = <b>${eng(Math.abs(V2(p) * I2(p)), 'W')}</b>`; },
});
const LEDC = { red: { Vf: 1.9, c: '#ff3b3b', nm: 630 }, yellow: { Vf: 2.05, c: '#ffd23b', nm: 590 }, green: { Vf: 2.9, c: '#3bff6e', nm: 525 }, blue: { Vf: 3.1, c: '#3b8bff', nm: 465 }, white: { Vf: 3.1, c: '#f2f6ff', nm: 0 } };
def('led', {
  name: 'LED', group: 'Semiconductors', prefix: 'LED', pins: L2, pinNames: ['anode', 'cathode'], bbox: [-1, -1.4, 1, 0.6],
  props: { color: 'red' }, nonlinear: true,
  meta: [{ k: 'color', label: 'Colour', opts: Object.keys(LEDC).map(k => [k, k[0].toUpperCase() + k.slice(1) + ' (' + LEDC[k].Vf + ' V)']) }],
  learn: 'A diode whose band gap sets both its colour and its forward voltage: ~1.9 V red, ~3 V blue/white (E = hc/λ). Above V<sub>f</sub> the current shoots up, so an LED must be fed through a resistor R = (V<sub>s</sub> − V<sub>f</sub>)/I — typically 10–20 mA. Without one it burns out in milliseconds. Reverse voltage above 5 V also kills it.',
  par(p) { const c = LEDC[p.props.color], n = 3; return { Is: 0.02 / Math.exp(c.Vf / (n * VT)), n }; },
  stamp(p, s) { if (p.st.broken) { s.g(0, 1, 1e-9); return; } const q = this.par(p); diodeLike(p, s, q.Is, q.n, 5, 0.1); },
  post(p, ctx) {
    const I = I2(p); p.st.lum = p.st.broken ? 0 : Math.max(0, I) / 0.02;
    if (p.st.broken) return;
    if (I > 0.035 && !p.st.warned) { p.st.warned = true; ctx.emit('warn', p, `${p.label} is overdriven: ${eng(I, 'A')} (max 30 mA). It is very bright and getting hot.`); }
    if (diodePost(p, ctx, 0.1, false, 'LED')) {
      const Vs = LEDC[p.props.color].Vf;
      ctx.emit('burn', p, I >= 0 ? `${p.label} burnt out at ${eng(I, 'A')} (rated 20 mA). An LED needs a series resistor: from 9 V, R = (9 − ${Vs})/0.02 ≈ ${Math.round((9 - Vs) / 0.02)} Ω.` : `${p.label} was reverse-biased beyond its 5 V limit, broke down and burnt out.`);
    }
  },
  info(p) { const I = I2(p); return [['Forward V', eng(V2(p), 'V')], ['Current', eng(I, 'A')], ['Brightness', p.st.broken ? 'dead' : pct(Math.min(3, Math.max(0, I) / 0.02))], ['Junction', p.st.T.toFixed(0) + ' °C'], ['Colour', LEDC[p.props.color].nm ? LEDC[p.props.color].nm + ' nm' : 'phosphor white']]; },
  explain(p) { const Vf = LEDC[p.props.color].Vf; return `For 20 mA from 5 V: R = (5 − ${Vf})/0.02 = <b>${Math.round((5 - Vf) / 0.02)} Ω</b>; from 9 V: <b>${Math.round((9 - Vf) / 0.02)} Ω</b>; from 12 V: <b>${Math.round((12 - Vf) / 0.02)} Ω</b>`; },
});

// transistors -----------------------------------------------------------
// numeric Jacobian helper for 3-terminal devices: f(v[3]) → currents into the device at each terminal
function nl3(p, s, f, v0) {
  const i0 = f(v0), J = new Array(9), h = 1e-7;
  for (let c = 0; c < 3; c++) { const v = v0.slice(); v[c] += h; const i1 = f(v); for (let r = 0; r < 3; r++) J[r * 3 + c] = (i1[r] - i0[r]) / h; }
  s.nl([0, 1, 2], i0, J, v0);
  return i0;
}
const bjtF = (beta, BV) => v => { // v = [B, C, E] for NPN → [iB, iC, iE] into the device
  const Is = 1e-14, br = 1, vbe = v[0] - v[2], vbc = v[0] - v[1];
  const ef = lexp(vbe / VT, 39) - 1, er = lexp(vbc / VT, 39) - 1;
  let ic = Is * (ef - er) - Is / br * er, ib = Is / beta * ef + Is / br * er;
  const [ia] = gap(Math.max(0, v[1] - v[2]), BV, 0.6); ic += Math.max(0, ia);  // C–E avalanche
  return [ib, ic, -(ib + ic)];
};
function bjtDef(type, pol) {
  def(type, {
    name: pol > 0 ? 'NPN transistor' : 'PNP transistor', group: 'Semiconductors', prefix: 'Q', pins: [[-2, 0], [1, -2], [1, 2]], pinNames: ['base', 'collector', 'emitter'], bbox: [-1.1, -1.3, 1.3, 1.3],
    props: { beta: 150, BV: 40 }, nonlinear: true,
    meta: [{ k: 'beta', label: 'Current gain βF', unit: '', min: 20, max: 500, step: 1 }, { k: 'BV', label: 'V_CEO breakdown', unit: 'V', opts: [[40, '40 V (2N3904)'], [80, '80 V'], [300, '300 V']] }],
    learn: pol > 0 ? 'A bipolar junction transistor: a small base current controls a collector current I<sub>C</sub> ≈ β·I<sub>B</sub> (active region). Drive the base hard and it saturates (V<sub>CE</sub> ≈ 0.1 V) — a switch. Ebers–Moll model, with collector–emitter avalanche at V<sub>CEO</sub>. A TO-92 package handles ~0.6 W before it cooks; transistors usually fail short.' : 'The PNP mirror image of the NPN: current flows out of the base, emitter at the most positive potential. Used as a high-side switch.',
    stamp(p, s) {
      if (p.st.broken) { s.g(1, 2, 2); s.g(0, 2, 0.05); return; }
      const f0 = bjtF(p.props.beta, +p.props.BV), f = pol > 0 ? f0 : v => f0(v.map(x => -x)).map(x => -x);
      const lim = p._lim || (p._lim = { be: 0, bc: 0 }), nV = VT, vc = nV * Math.log(nV / (Math.SQRT2 * 1e-14));
      const vB = s.v(0), vC = s.v(1), vE = s.v(2);
      let be = pol * (vB - vE), bc = pol * (vB - vC);
      const be2 = pnjlim(be, lim.be, nV, vc), bc2 = pnjlim(bc, lim.bc, nV, vc);
      if (be2 !== be || bc2 !== bc) s.limited();
      lim.be = be2; lim.bc = bc2;
      nl3(p, s, f, [vB, vB - pol * bc2, vB - pol * be2]);
    },
    post(p, ctx) {
      const st = p.st, [ib, ic] = p.pinI;
      st.P = Math.abs(ic * (p.pinV[1] - p.pinV[2])) + Math.abs(ib * (p.pinV[0] - p.pinV[2]));
      if (st.broken) return;
      heat(st, st.P, ctx.dt, 200, 3);
      if (st.T > 175) { st.broken = 'short'; ctx.dirty = true; ctx.emit('burn', p, `${p.label} cooked at ${eng(st.P, 'W')} (a TO-92 handles ~0.6 W) and failed short collector-to-emitter. ${Math.abs(p.pinV[1] - p.pinV[2]) > p.props.BV * 0.9 ? 'Its collector was driven into avalanche breakdown — an inductive load without a flyback diode does exactly that.' : 'In the active region it drops a lot of voltage at high current; drive the base harder to saturate it.'}`); }
    },
    region(p) { const vbe = (p.pinV[0] - p.pinV[2]) * pol, vce = (p.pinV[1] - p.pinV[2]) * pol; return p.st.broken ? 'FAILED SHORT' : vbe < 0.5 ? 'cut-off' : vce < 0.25 ? 'saturation' : 'active'; },
    info(p) { const [ib, ic] = p.pinI; return [['Region', this.region(p)], ['V_BE', eng(p.pinV[0] - p.pinV[2], 'V')], ['V_CE', eng(p.pinV[1] - p.pinV[2], 'V')], ['I_B', eng(ib, 'A')], ['I_C', eng(ic, 'A')], ['Power', eng(p.st.P || 0, 'W')]]; },
    explain(p) { const [ib, ic] = p.pinI; return `β<sub>eff</sub> = I<sub>C</sub>/I<sub>B</sub> = ${Math.abs(ib) > 1e-9 ? (ic / ib).toFixed(0) : '—'} (βF = ${p.props.beta})${this.region(p) === 'saturation' ? ' — saturated: less than β, the collector circuit limits I<sub>C</sub>' : ''}<br>P = V<sub>CE</sub>·I<sub>C</sub> = <b>${eng(p.st.P || 0, 'W')}</b>`; },
  });
}
bjtDef('npn', 1); bjtDef('pnp', -1);

const fetF = (Vth, k, BV, pol) => v => { // v = [G, D, S] → [iG, iD, iS] (into device), N-channel; pol flips for P
  const g = pol * v[0], d = pol * v[1], s = pol * v[2];
  let rev = d < s, vgs = g - (rev ? d : s), vds = Math.abs(d - s);
  const nv = 0.06, x = (vgs - Vth) / nv, vov = x > 30 ? vgs - Vth : nv * Math.log1p(Math.exp(x));
  let id = vds < vov ? k * (2 * vov * vds - vds * vds) : k * vov * vov; id *= 1 + 0.01 * vds;
  if (rev) id = -id;
  const vsd = s - d, bd = 1e-12 * (lexp(vsd / (1.5 * VT)) - 1);      // body diode S→D
  const [av] = gap(Math.max(0, d - s), BV, 0.8);                      // avalanche D→S
  const iD = id - bd + Math.max(0, av);
  return [0, pol * iD, -pol * iD];
};
function fetDef(type, pol) {
  def(type, {
    name: pol > 0 ? 'N-MOSFET' : 'P-MOSFET', group: 'Semiconductors', prefix: 'Q', pins: [[-2, 0], [1, -2], [1, 2]], pinNames: ['gate', 'drain', 'source'], bbox: [-1.1, -1.4, 1.5, 1.4],
    props: { Vth: 2, k: 2, BV: 60 }, nonlinear: true,
    meta: [{ k: 'Vth', label: 'Threshold V_GS(th)', unit: 'V', min: 0.5, max: 4, step: 0.1 }, { k: 'k', label: 'Transconductance k', unit: 'A/V²', min: 0.05, max: 20, log: true }, { k: 'BV', label: 'V_DSS rating', unit: 'V', opts: [[30, '30 V'], [60, '60 V'], [100, '100 V'], [600, '600 V']] }],
    learn: pol > 0 ? 'A voltage-controlled switch: no gate current, the gate–source voltage opens a channel once V<sub>GS</sub> > V<sub>th</sub>. Square-law model: saturation I<sub>D</sub> = k(V<sub>GS</sub>−V<sub>th</sub>)², triode below. Includes the body diode and drain avalanche at V<sub>DSS</sub>. The gate oxide ruptures above ±20 V. TO-220 without a heatsink: ~60 °C/W.' : 'P-channel: turns on when the gate is pulled below the source by more than |V<sub>th</sub>|. The usual high-side switch.',
    stamp(p, s) {
      const st = p.st;
      if (st.broken) { s.g(1, 2, 5); if (st.broken === 'gate') s.g(0, 2, 0.01); return; }
      const lim = p._lim || (p._lim = { g: 0, d: 0, s: 0 });
      const v = [s.v(0), s.v(1), s.v(2)], vl = [lim.g, lim.d, lim.s];
      let L = false;
      for (let i = 0; i < 3; i++) { const dv = v[i] - vl[i], mx = 1.5 + 0.1 * Math.abs(vl[i]); if (Math.abs(dv) > mx && s.iter > 0) { v[i] = vl[i] + Math.sign(dv) * mx; L = true; } }
      if (L) s.limited();
      lim.g = v[0]; lim.d = v[1]; lim.s = v[2];
      s.g(0, 2, 1e-9);
      nl3(p, s, fetF(+p.props.Vth, +p.props.k, +p.props.BV, pol), v);
    },
    post(p, ctx) {
      const st = p.st, id = p.pinI[1], vds = p.pinV[1] - p.pinV[2], vgs = p.pinV[0] - p.pinV[2];
      st.P = Math.abs(id * vds); if (st.broken) return;
      heat(st, st.P, ctx.dt, 62, 6);
      if (Math.abs(vgs) > 20) { st.broken = 'gate'; ctx.dirty = true; ctx.emit('burn', p, `${p.label}'s gate oxide ruptured: V_GS = ${eng(vgs, 'V')}, beyond the ±20 V limit. The oxide is ~50 nm thick — that is 400 MV/m. The gate is now shorted.`); }
      else if (st.T > 175) { st.broken = 'short'; ctx.dirty = true; ctx.emit('burn', p, `${p.label} overheated (${eng(st.P, 'W')}, ${st.T.toFixed(0)} °C) and failed short drain-to-source. ${vds * pol > p.props.BV * 0.95 ? 'It was avalanching: an inductive load drove the drain beyond V_DSS. Add a flyback diode.' : 'A half-on MOSFET is a resistor: drive the gate fully (V_GS ≫ V_th) or add a heatsink.'}`); }
    },
    region(p) { const vgs = (p.pinV[0] - p.pinV[2]) * pol, vds = (p.pinV[1] - p.pinV[2]) * pol, vt = +p.props.Vth; return p.st.broken ? 'FAILED' : vgs < vt ? 'off (cut-off)' : vds < vgs - vt ? 'on (triode / ohmic)' : 'saturation'; },
    info(p) { const id = p.pinI[1]; return [['Region', this.region(p)], ['V_GS', eng(p.pinV[0] - p.pinV[2], 'V')], ['V_DS', eng(p.pinV[1] - p.pinV[2], 'V')], ['I_D', eng(id, 'A')], ['Power', eng(p.st.P || 0, 'W')], ['Case', p.st.T.toFixed(0) + ' °C']]; },
    explain(p) { const vgs = Math.abs(p.pinV[0] - p.pinV[2]), vov = vgs - p.props.Vth; return vov > 0 ? `V<sub>ov</sub> = V<sub>GS</sub> − V<sub>th</sub> = ${vov.toFixed(2)} V; R<sub>DS(on)</sub> ≈ 1/(2k·V<sub>ov</sub>) = <b>${eng(1 / (2 * p.props.k * vov), 'Ω')}</b>` : `V<sub>GS</sub> below V<sub>th</sub> = ${p.props.Vth} V: no channel.`; },
  });
}
fetDef('nmos', 1); fetDef('pmos', -1);

// electromechanical ------------------------------------------------------
def('switch', {
  name: 'Toggle switch', group: 'Switches', prefix: 'SW', pins: L2, bbox: [-1.4, -1, 1.4, 0.6], interact: 'toggle',
  props: { on: false }, nonlinear: true, meta: [],
  learn: 'Closed: a few milliohms. Open: an air gap — an insulator until the field reaches breakdown (~350 V across a small gap), when it strikes an arc. Opening a switch on an inductive load is the classic way to see one. Click to flip.',
  stamp(p, s) { contact(s, 0, 1, p.props.on, p, 'c'); },
  post(p, ctx) { arcCheck(p, ctx, I2(p), p.props.on, p.label); },
  info(p) { return [['State', p.props.on ? 'closed' : p.st.arc ? 'OPEN — ARCING' : 'open'], ['Voltage', eng(V2(p), 'V')], ['Current', eng(I2(p), 'A')]]; },
  explain(p) { return p.props.on ? 'Closed: R ≈ 5 mΩ — essentially a wire.' : `Open: the gap holds off ${eng(Math.abs(V2(p)), 'V')}${p.st.arc ? ', but it has broken down and is arcing.' : '.'}`; },
});
def('button', {
  name: 'Push button', group: 'Switches', prefix: 'SW', pins: L2, bbox: [-1.4, -1.2, 1.4, 0.5], interact: 'momentary',
  props: { on: false }, nonlinear: true, meta: [],
  learn: 'Momentary normally-open contact: closed only while you hold it down.',
  stamp(p, s) { contact(s, 0, 1, p.props.on, p, 'c'); },
  post(p, ctx) { arcCheck(p, ctx, I2(p), p.props.on, p.label); },
  info(p) { return [['State', p.props.on ? 'pressed (closed)' : 'released (open)'], ['Current', eng(I2(p), 'A')]]; },
  explain() { return 'Hold the mouse button down on it to close it.'; },
});
def('spdt', {
  name: 'Changeover switch', group: 'Switches', prefix: 'SW', pins: [[-2, 0], [2, -1], [2, 1]], pinNames: ['common', 'A', 'B'], bbox: [-1.4, -1.4, 1.4, 1.4], interact: 'toggle',
  props: { on: false }, nonlinear: true, meta: [],
  learn: 'Single-pole double-throw: the common terminal connects to A or to B. Useful to charge a capacitor then discharge it, or to reverse a motor. Click to flip.',
  stamp(p, s) { contact(s, 0, 1, !p.props.on, p, 'a'); contact(s, 0, 2, p.props.on, p, 'b'); },
  post(p, ctx) { arcCheck(p, ctx, p.props.on ? p.pinI[1] : p.pinI[2], false, p.label); },
  info(p) { return [['Position', p.props.on ? 'common → B' : 'common → A'], ['Current', eng(p.pinI[0], 'A')]]; },
  explain(p) { return `Common is connected to <b>${p.props.on ? 'B' : 'A'}</b>.`; },
});
def('relay', {
  name: 'Relay', group: 'Switches', prefix: 'K', pins: [[-3, -1], [-3, 1], [3, -1], [3, 1]], pinNames: ['coil +', 'coil −', 'COM', 'NO'], bbox: [-2.2, -2, 2.2, 2],
  props: { Vc: 5 }, nonlinear: true,
  meta: [{ k: 'Vc', label: 'Coil voltage', unit: 'V', opts: [[5, '5 V (70 Ω)'], [12, '12 V (400 Ω)']] }],
  learn: 'An electromagnet pulls in an armature and closes a contact: a small current switches a big one, with galvanic isolation. It pulls in at ~60 % of rated coil current and drops out below ~25 % (hysteresis). The coil is an inductor — switching it off with a transistor without a flyback diode makes a large voltage spike.',
  init(p) { p.st.v = 0; p.st.i = 0; p.st.on = false; },
  coil(p) { return +p.props.Vc === 5 ? { R: 70, L: 0.2 } : { R: 400, L: 1.2 }; },
  stamp(p, s, ctx) {
    const st = p.st, { R, L } = this.coil(p);
    if (st.broken) s.g(0, 1, 1e-9); else indStamp(s, ctx, st, L, R, 0, 1);
    contact(s, 2, 3, st.on, p, 'c');
  },
  post(p, ctx) {
    const st = p.st, { R } = this.coil(p), I = p.pinI[0], In = p.props.Vc / R;
    st.v = p.pinV[0] - p.pinV[1]; indPost(st, st.broken ? 0 : I);
    const was = st.on;
    arcCheck(p, ctx, p.pinI[2], was, p.label);
    if (!st.on && Math.abs(I) > 0.6 * In) st.on = true; else if (st.on && Math.abs(I) < 0.25 * In) st.on = false;
    if (was !== st.on) { ctx.dirty = true; ctx.emit('click', p, ''); }
    st.P = I * I * R; heat(st, st.P, ctx.dt, 45, 10);
    if (!st.broken && st.T > 160) { st.broken = 'burnt'; st.on = false; ctx.dirty = true; ctx.emit('burn', p, `${p.label}'s coil burnt open: ${eng(st.P, 'W')} in a coil designed for ${eng(In * In * R, 'W')}. It was driven far above its rated ${p.props.Vc} V.`); }
  },
  info(p) { return [['Contact', p.st.on ? 'CLOSED (pulled in)' : 'open'], ['Coil current', eng(p.pinI[0], 'A')], ['Load current', eng(p.pinI[2], 'A')], ['Coil temp', p.st.T.toFixed(0) + ' °C']]; },
  explain(p) { const { R } = this.coil(p), In = p.props.Vc / R; return `Pull-in at ${eng(0.6 * In, 'A')}, drop-out at ${eng(0.25 * In, 'A')}; coil current now <b>${eng(Math.abs(p.pinI[0]), 'A')}</b>.`; },
});

def('lamp', {
  name: 'Incandescent lamp', group: 'Loads', prefix: 'LA', pins: L2, bbox: [-1.2, -2.6, 1.2, 0.5],
  props: { V: 12, P: 5 },
  meta: [{ k: 'V', label: 'Rated voltage', unit: 'V', opts: [[1.5, '1.5 V'], [6, '6 V'], [12, '12 V'], [24, '24 V'], [230, '230 V']] }, { k: 'P', label: 'Rated power', unit: 'W', opts: [[0.3, '0.3 W'], [2, '2 W'], [5, '5 W'], [21, '21 W'], [60, '60 W']] }],
  learn: 'A tungsten filament heated to ~2700 K glows by black-body radiation. Its resistance rises ~14× from cold to hot (R ∝ T<sup>1.2</sup>), so a cold lamp draws a big inrush current for a few tens of milliseconds — watch it on the scope. Light output goes roughly as V<sup>3.4</sup>; at 1.3× rated voltage the filament evaporates and snaps.',
  init(p) { p.st.Tk = 298; },
  R(p) { const Rh = p.props.V ** 2 / p.props.P; return Rh * Math.pow(Math.max(p.st.Tk, 298) / 2700, 1.2); },
  stamp(p, s) { s.g(0, 1, p.st.broken ? 1e-9 : 1 / this.R(p)); },
  post(p, ctx) {
    const st = p.st, I = I2(p), Pe = st.broken ? 0 : I * I * this.R(p), Pr = +p.props.P;
    const k = Pr / (2700 ** 4 - 298 ** 4), C = 0.06 * 4 * Pr / 2700 * Math.pow(Pr / 5, 0.15);
    let n = Math.max(1, Math.ceil(ctx.dt / 2e-4)); const h = ctx.dt / n;
    while (n--) { st.Tk += h * (Pe - k * (st.Tk ** 4 - 298 ** 4)) / C; if (st.Tk < 298) st.Tk = 298; }
    st.P = Pe; st.T = TAMB + (st.Tk - 298) * 0.04; st.lum = st.broken ? 0 : Math.pow(Math.max(0, st.Tk - 900) / 1800, 4.5);
    if (!st.broken && st.Tk > 3450) { st.broken = 'blown'; ctx.dirty = true; ctx.emit('pop', p, `${p.label}'s filament melted at ${st.Tk.toFixed(0)} K (tungsten melts at 3695 K). A ${p.props.V} V lamp at ${eng(Math.abs(V2(p)), 'V')} dissipates (V/V<sub>rated</sub>)<sup>1.6</sup> ≈ ${(Math.abs(V2(p)) / p.props.V) ** 1.6 > 0 ? ((Math.abs(V2(p)) / p.props.V) ** 1.6).toFixed(1) : 0}× its rated power.`); }
  },
  info(p) { return [['Voltage', eng(V2(p), 'V')], ['Current', eng(I2(p), 'A')], ['Filament R', eng(this.R(p), 'Ω')], ['Filament T', p.st.Tk.toFixed(0) + ' K'], ['Power', eng(p.st.P || 0, 'W')]]; },
  explain(p) { const Rh = p.props.V ** 2 / p.props.P; return `R<sub>hot</sub> = V²/P = <b>${eng(Rh, 'Ω')}</b>, R<sub>cold</sub> ≈ <b>${eng(Rh * Math.pow(298 / 2700, 1.2), 'Ω')}</b> → inrush ≈ ${(Math.pow(2700 / 298, 1.2)).toFixed(0)}× the running current`; },
});

const ROTOR = { fan: { name: 'Fan', tau: 0.45, air: true }, wheel: { name: 'Gear wheel', tau: 0.15, air: false }, flywheel: { name: 'Heavy flywheel', tau: 2.5, air: false } };
def('motor', {
  name: 'DC motor', group: 'Loads', prefix: 'M', pins: [[-3, 0], [3, 0]], pinNames: ['+', '−'], bbox: [-2, -2, 2, 2], interact: 'motor',
  props: { V: 12, rpm: 6000, Is: 3, load: 0, rotor: 'fan', jam: false },
  meta: [{ k: 'V', label: 'Rated voltage', unit: 'V', opts: [[3, '3 V'], [6, '6 V'], [12, '12 V'], [24, '24 V']] }, { k: 'rpm', label: 'No-load speed', unit: 'rpm', min: 500, max: 20000, log: true }, { k: 'Is', label: 'Stall current', unit: 'A', min: 0.1, max: 30, log: true }, { k: 'rotor', label: 'Rotor', opts: Object.entries(ROTOR).map(([k, r]) => [k, r.name]) }, { k: 'load', label: 'Load torque (× stall)', unit: '', min: 0, max: 1.2, step: 0.01 }, { k: 'jam', label: 'Jam the rotor', bool: true }],
  learn: 'A permanent-magnet DC motor is an armature resistance R<sub>a</sub>, an inductance and a back-EMF E = k·ω in series. At standstill nothing opposes the supply, so the stall current V/R<sub>a</sub> is 10–20× the running current; as it speeds up the back-EMF rises and the current falls. Jam it and the winding cooks. Over-volt it and the rotor spins until it flies apart. Disconnected and spinning, it is a generator.',
  init(p) { p.st.w = 0; p.st.i = 0; p.st.ang = 0; },
  par(p) {
    const { V, rpm, Is } = p.props, rot = ROTOR[p.props.rotor], w0 = rpm * Math.PI / 30, Ra = V / Is, I0 = 0.07 * Is;
    const ke = (V - I0 * Ra) / w0, b = ke * I0 / w0, J = rot.tau * ke * ke / Ra;
    // fan: air drag sized so the fan runs at 75 % of no-load speed at rated voltage
    let kf = 0; if (rot.air) { const w = 0.75 * w0, i = (V - ke * w) / Ra; kf = Math.max(0, (ke * i - b * w) / (w * w)); }
    return { Ra, La: Ra * 4e-4, ke, b, J, kf, w0, Ts: ke * Is };
  },
  stamp(p, s, ctx) {
    const st = p.st; if (st.broken) { s.g(0, 1, 1e-9); return; }
    const q = this.par(p), g = 1 / (q.Ra + q.La / ctx.dt), e = q.ke * st.w;
    s.g(0, 1, g); s.i(1, 0, g * e); s.i(0, 1, g * (q.La / ctx.dt) * st.i);
  },
  post(p, ctx) {
    const st = p.st, q = this.par(p), I = st.broken ? 0 : I2(p), dt = ctx.dt; st.i = I;
    const Te = q.ke * I, dead = st.rotorGone, Tl = (+p.props.load) * q.Ts;
    if (p.props.jam && !dead) st.w = 0;
    else {
      const Tf = q.b * st.w + (dead ? 0 : q.kf * st.w * Math.abs(st.w)), J = dead ? q.J * 0.3 : q.J;
      let a = (Te - Tf) / J; st.w += a * dt;
      if (Tl > 0) { const dw = Tl / J * dt; if (Math.abs(st.w) <= dw) st.w = 0; else st.w -= Math.sign(st.w) * dw; }
    }
    st.ang = (st.ang + st.w * dt) % (2 * Math.PI);
    st.Te = Te; st.Pm = Te * st.w; st.Pin = V2(p) * I;
    st.P = I * I * q.Ra; heat(st, st.P, dt, 60 / ((0.3 * p.props.Is) ** 2 * q.Ra), 20);
    if (!st.broken && st.T > 200) { st.broken = 'burnt'; ctx.dirty = true; ctx.emit('fire', p, `${p.label}'s winding burnt out at ${st.T.toFixed(0)} °C. ${Math.abs(st.w) < 0.1 * q.w0 ? `Stalled, there is no back-EMF: it drew the full stall current ${eng(Math.abs(I), 'A')} = V/R<sub>a</sub> and turned it all into heat.` : `It was drawing ${eng(Math.abs(I), 'A')} against a heavy load.`}`); }
    if (!dead && Math.abs(st.w) > 1.85 * q.w0) { st.rotorGone = true; ctx.emit('explode', p, `${p.label}'s ${ROTOR[p.props.rotor].name.toLowerCase()} disintegrated at ${(Math.abs(st.w) * 30 / Math.PI).toFixed(0)} rpm. No-load speed is proportional to voltage (ω ≈ V/k), so ${eng(Math.abs(V2(p)), 'V')} on a ${p.props.V} V motor spun it to ${(Math.abs(st.w) / q.w0).toFixed(1)}× its design speed; the centrifugal stress (∝ ω²) tore it apart.`); }
  },
  info(p) { const st = p.st, q = this.par(p); return [['Speed', (st.w * 30 / Math.PI).toFixed(0) + ' rpm'], ['Current', eng(st.i, 'A')], ['Back-EMF', eng(q.ke * st.w, 'V')], ['Torque', eng(st.Te || 0, 'N·m')], ['Efficiency', st.Pin > 0.01 ? pct(Math.max(0, st.Pm / st.Pin)) : '—'], ['Winding', st.T.toFixed(0) + ' °C']]; },
  explain(p) { const st = p.st, q = this.par(p), v = V2(p); return `I = (V − kω)/R<sub>a</sub> = (${v.toFixed(2)} − ${(q.ke * st.w).toFixed(2)})/${q.Ra.toFixed(2)} Ω = <b>${eng((v - q.ke * st.w) / q.Ra, 'A')}</b><br>Stall current V/R<sub>a</sub> = <b>${eng(p.props.V / q.Ra, 'A')}</b>`; },
});

// instruments ------------------------------------------------------------
function meterPost(p, ctx, x) { const st = p.st, k = 1 - Math.exp(-ctx.dt / 0.08); st.avg = (st.avg ?? x) + (x - (st.avg ?? x)) * k; st.ms = (st.ms ?? x * x) + (x * x - (st.ms ?? x * x)) * k; }
def('voltmeter', {
  name: 'Voltmeter', group: 'Instruments', prefix: 'VM', pins: L2, pinNames: ['+ (V)', '− (COM)'], bbox: [-1.8, -2.4, 1.8, 0.7],
  props: { mode: 'dc' }, meta: [{ k: 'mode', label: 'Mode', opts: [['dc', 'DC (average)'], ['ac', 'AC (true rms)']] }],
  learn: 'Connect in PARALLEL with what you measure. 10 MΩ input resistance, so it barely loads the circuit — but on a high-impedance divider even 10 MΩ shifts the reading. Reads + minus COM.',
  stamp(p, s) { s.g(0, 1, 1e-7); },
  post(p, ctx) { meterPost(p, ctx, V2(p)); },
  reading(p) { return p.props.mode === 'ac' ? Math.sqrt(Math.max(0, p.st.ms || 0)) : (p.st.avg || 0); },
  info(p) { return [['Reading', eng(this.reading(p), 'V')], ['Instantaneous', eng(V2(p), 'V')], ['Meter current', eng(I2(p), 'A')]]; },
  explain() { return 'Ideal voltmeter: infinite resistance. This one: 10 MΩ.'; },
});
def('ammeter', {
  name: 'Ammeter', group: 'Instruments', prefix: 'AM', pins: L2, pinNames: ['+ (A)', '− (COM)'], bbox: [-1.8, -2.4, 1.8, 0.7],
  props: { mode: 'dc' }, meta: [{ k: 'mode', label: 'Mode', opts: [['dc', 'DC (average)'], ['ac', 'AC (true rms)']] }],
  learn: 'Connect in SERIES so the current flows through it. Its shunt is only 10 mΩ — put it across a battery (in parallel) and it is a dead short: the meter\'s internal 10 A fuse blows. Every engineering student does this once.',
  stamp(p, s) { if (p.st.broken) contact(s, 0, 1, false, p, 'g'); else s.g(0, 1, 100); },
  post(p, ctx) {
    const st = p.st, I = I2(p); meterPost(p, ctx, I);
    if (st.broken) return;
    st.th = (st.th || 0) + ((I / 10) ** 2 - (st.th || 0)) * (1 - Math.exp(-ctx.dt / 0.2));
    if (st.th > 2) { st.broken = 'blown'; ctx.dirty = true; ctx.emit('blow', p, `${p.label}'s internal 10 A fuse blew (${eng(Math.abs(I), 'A')}). An ammeter is a near-zero resistance: wired in parallel with a source it short-circuits it. Ammeters go in series, voltmeters in parallel.`); }
  },
  reading(p) { return p.props.mode === 'ac' ? Math.sqrt(Math.max(0, p.st.ms || 0)) : (p.st.avg || 0); },
  info(p) { return [['Reading', eng(this.reading(p), 'A')], ['Burden voltage', eng(V2(p), 'V')], ['Fuse', p.st.broken ? 'BLOWN' : 'OK (10 A)']]; },
  explain() { return 'Ideal ammeter: zero resistance. This one: 10 mΩ shunt + 10 A fuse.'; },
});

// logic ------------------------------------------------------------------
const hi = (v, prev) => prev ? v > 1.5 : v > 2.5;    // input with hysteresis (Schmitt-like)
function logicOut(s, o, high) { s.g(o, GND, 1 / 30); s.i(GND, o, (high ? VCC : 0) / 30); }
function logicHeat(p, ctx, outs) {
  const st = p.st; let P = 0;
  for (const k of outs) { const I = p.pinI[k]; P += I * I * 30; }
  st.P = P; heat(st, P, ctx.dt, 110, 1.2);
  if (!st.broken && st.T > 150) { st.broken = 'fried'; ctx.dirty = true; ctx.emit('burn', p, `${p.label}'s output stage fried (${eng(P, 'W')}): a logic output can source or sink ~20 mA, but it was shorted or driving a load without a resistor. The magic smoke has escaped.`); }
}
const GATES = { not: ['NOT', 1, a => !a], buf: ['Buffer', 1, a => a], and: ['AND', 2, (a, b) => a && b], or: ['OR', 2, (a, b) => a || b], nand: ['NAND', 2, (a, b) => !(a && b)], nor: ['NOR', 2, (a, b) => !(a || b)], xor: ['XOR', 2, (a, b) => a !== b], xnor: ['XNOR', 2, (a, b) => a === b] };
for (const [type, [nm, nin, fn]] of Object.entries(GATES)) {
  def(type, {
    name: nm + ' gate', group: 'Logic', prefix: 'U', gate: true, nin, fn,
    pins: nin === 1 ? [[-3, 0], [3, 0]] : [[-3, -1], [-3, 1], [3, 0]], pinNames: nin === 1 ? ['in', 'out'] : ['A', 'B', 'out'], bbox: [-2, -1.6, 2, 1.6],
    props: {}, meta: [],
    learn: { not: 'Inverter: output is the opposite of the input.', buf: 'Buffer: copies its input, but with a strong output that can drive loads.', and: 'Output is 1 only when A AND B are 1.', or: 'Output is 1 when A OR B (or both) are 1.', nand: 'NOT-AND. Universal: every other gate can be built from NANDs alone.', nor: 'NOT-OR. Also universal; two cross-coupled NORs make an SR latch — one bit of memory.', xor: 'Exclusive OR: 1 when the inputs differ. It is the sum bit of a binary adder.', xnor: 'Equivalence: 1 when the inputs are equal.' }[type] + ' 5 V CMOS: inputs read 1 above ~2.5 V (with hysteresis) and have weak pull-downs; outputs have ~30 Ω drive and are damaged by shorts.',
    init(p) { p.st.out = fn(false, false); },
    stamp(p, s) {
      const o = nin; for (let k = 0; k < nin; k++) s.g(k, GND, 1e-6);
      if (p.st.broken) s.g(o, GND, 1e-9); else logicOut(s, o, p.st.out);
    },
    post(p, ctx) {
      const st = p.st; st.ins = st.ins || [false, false];
      for (let k = 0; k < nin; k++) st.ins[k] = hi(p.pinV[k], st.ins[k]);
      const out = !!fn(st.ins[0], st.ins[1]); if (out !== st.out) { st.out = out; }
      logicHeat(p, ctx, [nin]);
    },
    info(p) { const st = p.st; return [['Inputs', (st.ins || []).slice(0, nin).map(b => b ? 1 : 0).join(' ')], ['Output', st.broken ? 'DEAD' : st.out ? '1 (5 V)' : '0 (0 V)'], ['Output V', eng(p.pinV[nin], 'V')], ['Output I', eng(-p.pinI[nin], 'A')]]; },
    explain(p) {
      const st = p.st, rows = nin === 1 ? [[0], [1]] : [[0, 0], [0, 1], [1, 0], [1, 1]], cur = (st.ins || []).slice(0, nin).map(b => b ? 1 : 0).join('');
      return '<table class="tt"><tr>' + (nin === 1 ? '<th>in</th>' : '<th>A</th><th>B</th>') + '<th>out</th></tr>' + rows.map(r => `<tr${r.join('') === cur ? ' class="on"' : ''}>${r.map(x => `<td>${x}</td>`).join('')}<td>${fn(!!r[0], !!r[1]) ? 1 : 0}</td></tr>`).join('') + '</table>';
    },
  });
}
def('dff', {
  name: 'D flip-flop', group: 'Logic', prefix: 'U', pins: [[-3, -1], [-3, 1], [3, -1], [3, 1]], pinNames: ['D', 'CLK', 'Q', 'Q̄'], bbox: [-2, -2, 2, 2],
  props: {}, meta: [],
  learn: 'Edge-triggered memory: on each rising edge of CLK, Q takes the value of D and holds it until the next edge. Feed Q̄ back to D and it toggles every clock — a divide-by-2. Chain them (Q̄ → next CLK) for a ripple counter.',
  init(p) { p.st.q = false; p.st.clk = true; },
  stamp(p, s) { s.g(0, GND, 1e-6); s.g(1, GND, 1e-6); if (p.st.broken) { s.g(2, GND, 1e-9); s.g(3, GND, 1e-9); return; } logicOut(s, 2, p.st.q); logicOut(s, 3, !p.st.q); },
  post(p, ctx) {
    const st = p.st, c = hi(p.pinV[1], st.clk);
    if (c && !st.clk) st.q = hi(p.pinV[0], st.q);
    st.clk = c; logicHeat(p, ctx, [2, 3]);
  },
  info(p) { return [['Q', p.st.q ? 1 : 0], ['D', hi(p.pinV[0]) ? 1 : 0], ['CLK', p.st.clk ? 1 : 0]]; },
  explain() { return 'Q<sub>n+1</sub> = D at every rising clock edge.'; },
});
def('logicsw', {
  name: 'Logic input', group: 'Logic', prefix: 'IN', pins: [[2, 0]], pinNames: ['out'], bbox: [-1.4, -0.9, 1.2, 0.9], interact: 'toggle',
  props: { on: false }, meta: [],
  learn: 'A 0 / 5 V logic source (with 30 Ω output resistance). Click to toggle.',
  stamp(p, s) { logicOut(s, 0, p.props.on); },
  post(p, ctx) { logicHeat(p, ctx, [0]); },
  info(p) { return [['Output', p.props.on ? '1 (5 V)' : '0 (0 V)'], ['Current', eng(-p.pinI[0], 'A')]]; },
  explain() { return 'Click to toggle.'; },
});
def('clock', {
  name: 'Clock', group: 'Logic', prefix: 'CLK', pins: [[2, 0]], pinNames: ['out'], bbox: [-1.4, -0.9, 1.2, 0.9],
  props: { f: 1, duty: 0.5 }, meta: [{ k: 'f', label: 'Frequency', unit: 'Hz', min: 0.1, max: 1000, log: true }, { k: 'duty', label: 'Duty cycle (PWM)', unit: '', min: 0.02, max: 0.98, step: 0.01 }],
  learn: 'A square wave between 0 and 5 V. Its duty cycle makes it a PWM signal: average voltage = duty × 5 V — drive a MOSFET with it to control a motor\'s speed.',
  stamp(p, s, ctx) { logicOut(s, 0, ((ctx.t * p.props.f) % 1) < p.props.duty); },
  post(p, ctx) { logicHeat(p, ctx, [0]); },
  info(p) { return [['Frequency', eng(p.props.f, 'Hz')], ['Duty', pct(p.props.duty)], ['Average', eng(5 * p.props.duty, 'V')], ['Output', eng(p.pinV[0], 'V')]]; },
  explain(p) { return `Period T = 1/f = ${eng(1 / p.props.f, 's')}; high for ${eng(p.props.duty / p.props.f, 's')}.`; },
});
def('probe', {
  name: 'Logic probe', group: 'Logic', prefix: 'P', pins: [[-2, 0]], pinNames: ['in'], bbox: [-1.2, -0.8, 0.9, 0.8],
  props: {}, meta: [],
  learn: 'Shows the logic level at a node: 1 above 2 V, 0 below 0.8 V, and "?" in between — an invalid level that a real gate may read either way.',
  stamp(p, s) { s.g(0, GND, 1e-6); },
  post(p) { const v = p.pinV[0]; p.st.lv = v > 2 ? 1 : v < 0.8 ? 0 : -1; },
  info(p) { return [['Level', p.st.lv === 1 ? '1 (HIGH)' : p.st.lv === 0 ? '0 (LOW)' : '? (invalid)'], ['Voltage', eng(p.pinV[0], 'V')]]; },
  explain() { return 'V<sub>IH</sub> = 2.0 V, V<sub>IL</sub> = 0.8 V.'; },
});
def('hexdisp', {
  name: 'Hex display', group: 'Logic', prefix: 'DS', pins: [[-3, -3], [-3, -1], [-3, 1], [-3, 3]], pinNames: ['1', '2', '4', '8'], bbox: [-2, -4, 2, 4],
  props: {}, meta: [],
  learn: 'Shows the 4-bit binary number on its inputs (weights 1, 2, 4, 8) as a hexadecimal digit 0–F.',
  stamp(p, s) { for (let k = 0; k < 4; k++) s.g(k, GND, 1e-6); },
  post(p) { let n = 0; for (let k = 0; k < 4; k++) if (p.pinV[k] > 2.5) n |= 1 << k; p.st.n = n; },
  info(p) { const n = p.st.n || 0; return [['Binary', n.toString(2).padStart(4, '0')], ['Decimal', n], ['Hex', n.toString(16).toUpperCase()]]; },
  explain(p) { const n = p.st.n || 0; return [8, 4, 2, 1].map(w => `${(n & w) ? 1 : 0}×${w}`).join(' + ') + ` = <b>${n}</b>`; },
});

// ---------- engine ----------
function lu(A, b, n) { // in-place Gaussian elimination with partial pivoting; solution in b
  for (let k = 0; k < n; k++) {
    let piv = k, mx = Math.abs(A[k * n + k]);
    for (let i = k + 1; i < n; i++) { const a = Math.abs(A[i * n + k]); if (a > mx) { mx = a; piv = i; } }
    if (mx < 1e-30) { A[k * n + k] = 1e-30; }
    else if (piv !== k) {
      for (let j = k; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[piv * n + j]; A[piv * n + j] = t; }
      const t = b[k]; b[k] = b[piv]; b[piv] = t;
    }
    const akk = A[k * n + k];
    for (let i = k + 1; i < n; i++) {
      const f = A[i * n + k] / akk; if (f === 0) continue;
      for (let j = k + 1; j < n; j++) A[i * n + j] -= f * A[k * n + j];
      b[i] -= f * b[k];
    }
  }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= A[i * n + j] * b[j]; b[i] = s / A[i * n + i]; }
}

// stamp recorder handed to part models
const S = {
  p: null, k: 0, Y: null, b: null, x: null, n: null, iter: 0, _lim: false,
  v(i) { const g = this.n[i]; return g < 0 ? 0 : this.x[g]; },
  g(a, c, val) { const k = this.k, Y = this.Y; if (a >= 0) Y[a * k + a] += val; if (c >= 0) Y[c * k + c] += val; if (a >= 0 && c >= 0) { Y[a * k + c] -= val; Y[c * k + a] -= val; } },
  i(a, c, I) { if (a >= 0) this.b[a] -= I; if (c >= 0) this.b[c] += I; },
  nl(idx, i0, J, v0) { const m = idx.length, k = this.k; for (let r = 0; r < m; r++) { let s = i0[r]; for (let c = 0; c < m; c++) { this.Y[idx[r] * k + idx[c]] += J[r * m + c]; s -= J[r * m + c] * v0[c]; } this.b[idx[r]] -= s; } },
  limited() { this._lim = true; },
};

class Engine {
  constructor() { this.parts = []; this.wires = []; this.t = 0; this.events = []; this.dirtyNet = true; this.be = 2; this.stats = { iters: 0, steps: 0, fail: 0 }; this.n = 0; }
  static pinPos(p, k) {
    const d = DEFS[p.type], [px, py] = d.pins[k]; let x = p.flip ? -px : px, y = py;
    for (let r = 0; r < (p.rot & 3); r++) { const t = x; x = -y; y = t; }
    return [p.x + x, p.y + y];
  }
  initPart(p) {
    const d = DEFS[p.type]; p.st = p.st || {}; if (p.st.T == null) p.st.T = TAMB;
    if (!p.st._init) { p.st._init = true; d.init && d.init(p); }
    const k = d.pins.length; p.pinI = p.pinI && p.pinI.length === k ? p.pinI : new Array(k).fill(0); p.pinV = p.pinV && p.pinV.length === k ? p.pinV : new Array(k).fill(0);
    p._Y = new Float64Array(k * k); p._b = new Float64Array(k);
  }
  repair(p) { const keep = { T: TAMB }; p.st = keep; p._lim = null; this.initPart(p); this.be = 2; }
  build() {
    const pts = new Map(), XY = [], deg = [];
    const pid = (x, y) => { const key = x + ',' + y; let i = pts.get(key); if (i === undefined) { i = XY.length; pts.set(key, i); XY.push([x, y]); deg.push(0); } return i; };
    for (const p of this.parts) { this.initPart(p); p._pp = DEFS[p.type].pins.map((_, k) => { const [x, y] = Engine.pinPos(p, k); const i = pid(x, y); deg[i]++; return i; }); }
    const W = this.wires.filter(w => !w.broken);
    for (const w of W) { w._a = pid(w.x1, w.y1); w._b = pid(w.x2, w.y2); }
    // a wire's interior joins only other wires' END points (a T-junction); a pin lying under a wire does not connect
    const ends = [...new Set(W.flatMap(w => [w._a, w._b]))];
    const par = XY.map((_, i) => i), find = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; }, uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
    for (const w of W) {
      const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L2 = dx * dx + dy * dy, on = [];
      if (L2 > 0) for (const i of ends) {
        if (i === w._a || i === w._b) continue;
        const [x, y] = XY[i], t = ((x - w.x1) * dx + (y - w.y1) * dy) / L2;
        if (t <= 0 || t >= 1) continue;
        if (Math.abs((x - w.x1) * dy - (y - w.y1) * dx) < 1e-9) on.push([t, i]);
      }
      on.sort((a, b) => a[0] - b[0]);
      const chain = [w._a, ...on.map(o => o[1]), w._b]; w._segs = [];
      for (let j = 0; j + 1 < chain.length; j++) { w._segs.push([chain[j], chain[j + 1]]); uni(chain[j], chain[j + 1]); deg[chain[j]]++; deg[chain[j + 1]]++; }
    }
    // nets
    const netOf = new Int32Array(XY.length).fill(-1); let nn = 0;
    for (let i = 0; i < XY.length; i++) { const r = find(i); if (netOf[r] < 0) netOf[r] = nn++; netOf[i] = netOf[r]; }
    let ref = -1;
    const g = this.parts.find(p => p.type === 'ground');
    if (g) ref = netOf[g._pp[0]];
    else { const src = this.parts.find(p => ['battery', 'supply', 'acsrc'].includes(p.type)); if (src) ref = netOf[src._pp[1]]; }
    const grounds = new Set(this.parts.filter(p => p.type === 'ground').map(p => netOf[p._pp[0]]));
    const idx = new Int32Array(nn); let n = 0;
    for (let i = 0; i < nn; i++) idx[i] = (i === ref || grounds.has(i)) ? -1 : n++;
    for (const p of this.parts) p.n = p._pp.map(i => idx[netOf[i]]);
    this.n = n; this.XY = XY; this.deg = deg; this.netOf = netOf; this.netIdx = idx; this.pts = pts; this.nNets = nn; this.ref = ref;
    this.A = new Float64Array(n * n); this.rhs = new Float64Array(n); const old = this.x; this.x = new Float64Array(n);
    this.nonlinear = this.parts.some(p => DEFS[p.type].nonlinear); this.checks = this.parts.some(p => DEFS[p.type].check);
    // per-net wire graphs (for wire-current estimates)
    this.nets = Array.from({ length: nn }, () => ({ pts: [], segs: [] }));
    for (let i = 0; i < XY.length; i++) this.nets[netOf[i]].pts.push(i);
    for (const w of W) for (const s of w._segs) this.nets[netOf[s[0]]].segs.push({ w, a: s[0], b: s[1], I: 0 });
    this.prepWires();
    this.dirtyNet = false; this.be = 2;
    if (old) this.relax(); // re-settle node voltages after an edit
  }
  relax() { for (let i = 0; i < 3; i++) this.solve(1e-6, true); }
  pointV(i) { const k = this.netIdx[this.netOf[i]]; return k < 0 ? 0 : this.x[k]; }
  keyV(x, y) { const i = this.pts && this.pts.get(x + ',' + y); return i === undefined ? null : this.pointV(i); }
  solve(dt, dry) {
    const n = this.n, A = this.A, b = this.rhs, x = this.x, parts = this.parts;
    const ctx = this.ctx || (this.ctx = { emit: (kind, p, msg) => this.events.push({ t: this.t, kind, p, msg }) });
    ctx.dt = dt; ctx.t = this.t + dt; ctx.be = this.be > 0 || dry || dt !== this._lastDt; ctx.dirty = false;
    const maxIt = this.nonlinear ? 80 : 1, xn = this._xn && this._xn.length === n ? this._xn : (this._xn = new Float64Array(n));
    let it = 0, ok = false;
    for (; it < maxIt; it++) {
      A.fill(0); b.fill(0); S.x = x; S.iter = it; S._lim = false;
      for (const p of parts) {
        const d = DEFS[p.type], k = d.pins.length; S.p = p; S.k = k; S.Y = p._Y; S.b = p._b; S.n = p.n; p._Y.fill(0); p._b.fill(0);
        d.stamp(p, S, ctx);
        const nn = p.n;
        for (let r = 0; r < k; r++) { const gr = nn[r]; if (gr < 0) continue; b[gr] += p._b[r]; for (let c = 0; c < k; c++) { const gc = nn[c]; if (gc >= 0) A[gr * n + gc] += p._Y[r * k + c]; } }
      }
      for (let i = 0; i < n; i++) A[i * n + i] += GMIN;
      xn.set(b); lu(A, xn, n);
      if (!this.nonlinear) { x.set(xn); ok = true; break; }
      let conv = !S._lim;
      for (let i = 0; i < n && conv; i++) { const d = Math.abs(xn[i] - x[i]); if (!(d <= 1e-6 + 1e-6 * Math.abs(xn[i]))) conv = false; }
      for (let i = 0; i < n; i++) x[i] = isFinite(xn[i]) ? xn[i] : 0;
      if (conv) { ok = true; it++; break; }
    }
    this.stats.iters += it; if (!ok) this.stats.fail++;
    // piecewise parts (e.g. the lab supply's CV/CC) may ask for the step to be solved again in another mode
    if (!dry && this.checks && (this._redo = (this._redo || 0) + 1) <= 3) {
      let again = false;
      for (const p of parts) { const d = DEFS[p.type]; if (d.check) { const k = p.pinV.length, nn = p.n, Y = p._Y, bl = p._b; for (let j = 0; j < k; j++) p.pinV[j] = nn[j] < 0 ? 0 : x[nn[j]]; for (let r = 0; r < k; r++) { let s = -bl[r]; for (let c = 0; c < k; c++) s += Y[r * k + c] * p.pinV[c]; p.pinI[r] = s; } if (!d.check(p)) again = true; } }
      if (again) { this.be = Math.max(this.be, 2); return this.solve(dt, false); }
    }
    this._redo = 0;
    // pin voltages and currents from each part's own stamp
    for (const p of parts) {
      const k = p.pinV.length, nn = p.n, Y = p._Y, bl = p._b;
      for (let j = 0; j < k; j++) p.pinV[j] = nn[j] < 0 ? 0 : x[nn[j]];
      for (let r = 0; r < k; r++) { let s = -bl[r]; for (let c = 0; c < k; c++) s += Y[r * k + c] * p.pinV[c]; p.pinI[r] = s; }
    }
    if (dry) return ok;
    for (const p of parts) DEFS[p.type].post(p, ctx);
    this.wireCurrents(); this.heatWires(dt);
    this.t += dt; this.stats.steps++; this._lastDt = dt;
    if (this.be > 0) this.be--;
    if (ctx.dirty) this.be = 2;
    return ok;
  }
  step(dt) { if (this.dirtyNet) this.build(); return this.solve(dt, false); }
  // wire currents: per net, distribute the pin currents over its wire graph (unit conductances).
  // The graph's reduced Laplacian depends only on topology, so its inverse is cached per net at build time.
  prepWires() {
    for (const net of this.nets) {
      net.loc = new Map(net.pts.map((pi, j) => [pi, j])); net.Li = null;
      const m = net.pts.length; if (!net.segs.length || m < 3) continue;
      const n = m - 1, A = new Float64Array(n * n);
      for (const s of net.segs) { const a = net.loc.get(s.a) - 1, c = net.loc.get(s.b) - 1; if (a >= 0) A[a * n + a] += 1; if (c >= 0) A[c * n + c] += 1; if (a >= 0 && c >= 0) { A[a * n + c] -= 1; A[c * n + a] -= 1; } }
      for (let i = 0; i < n; i++) A[i * n + i] += 1e-9;
      const Li = new Float64Array(n * n);
      for (let j = 0; j < n; j++) { const e = new Float64Array(n); e[j] = 1; lu(A.slice(), e, n); for (let i = 0; i < n; i++) Li[i * n + j] = e[i]; }
      net.Li = Li; net.pot = new Float64Array(m);
    }
    this.inj = new Float64Array(this.XY.length);
  }
  wireCurrents() {
    const inj = this.inj; inj.fill(0);
    for (const p of this.parts) { const pp = p._pp; for (let k = 0; k < pp.length; k++) inj[pp[k]] -= p.pinI[k]; } // current leaving each part into its net
    for (const net of this.nets) {
      if (!net.segs.length) continue;
      if (!net.Li) { const s = net.segs[0]; s.I = net.segs.length === 1 ? inj[s.a] : 0; continue; }
      const P = net.pts, m = P.length, n = m - 1, Li = net.Li, pot = net.pot; pot[0] = 0;
      for (let i = 0; i < n; i++) { let v = 0; for (let j = 0; j < n; j++) v += Li[i * n + j] * inj[P[j + 1]]; pot[i + 1] = v; }
      for (const s of net.segs) s.I = pot[net.loc.get(s.a)] - pot[net.loc.get(s.b)];
    }
  }
  // wire heating (22 AWG hook-up wire, ~7 A continuous): insulation smokes ~150 °C, copper fuses ~1000 °C
  heatWires(dt) {
    let smoke = 0, broke = 0, Imax = 0;
    for (const w of this.wires) w._I = 0;
    for (const net of this.nets) for (const s of net.segs) s.w._I = Math.max(s.w._I, Math.abs(s.I));
    for (const w of this.wires) {
      if (w.broken) continue;
      const I = w._I || 0; if (w.T == null) w.T = TAMB;
      if (I < 3 && w.T < 26) continue;
      if (w._k == null) w._k = 0.8 + 0.4 * Math.random(); // no two wires are quite the same
      heat(w, I * I * 0.01, dt, w._k * 30 / (49 * 0.01), I > 30 ? 0.5 : 3);
      if (w.T > 150 && !w.smoked) { w.smoked = true; smoke++; Imax = Math.max(Imax, I); }
      if (w.T < 100) w.smoked = false;
      if (w.T > 1000) { w.broken = true; this.dirtyNet = true; broke++; Imax = Math.max(Imax, I); }
    }
    if (broke) this.events.push({ t: this.t, kind: 'wire', w: true, msg: `${broke > 1 ? broke + ' wires' : 'A wire'} carrying ${Imax.toFixed(0)} A glowed red and fused open — the copper itself became the fuse. In a real installation this is how fires start: the fuse belongs at the source, sized for the wire.` });
    else if (smoke) this.events.push({ t: this.t, kind: 'smoke', w: true, msg: `Wiring is carrying ${Imax.toFixed(0)} A and its insulation is melting (thin hook-up wire is good for ~7 A). That is a short circuit: nothing but wire and the source's internal resistance limits the current.` });
  }
}

const api = { DEFS, Engine, eng, parseEng, CHEM, LEDC, DMOD, ROTOR, VT, TAMB };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else G.CL = api;
})(typeof window !== 'undefined' ? window : globalThis);
