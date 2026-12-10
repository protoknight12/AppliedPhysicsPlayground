// Thrust stand: spin any motor + prop pair on a stiff bench pack and compare up to three setups.
// Uses the same motor/prop solver as the performance panel and the flight model.
import { rotorSet, G, SOUND } from './physics.js';
import * as P from './parts.js';

const COLS = ['#2fd0c0', '#ffc857', '#ff6aa2', '#9db4ff'];
const fmt = (x, d = 0) => (x == null || !isFinite(x) ? '—' : x.toFixed(d));

// Sweep one setup from 5 % to 100 % throttle.
export function sweep(motor, prop, cells) {
  const bat = { chem: 'lipo', s: cells, r: 0.0025 * cells + 0.004 };   // stiff bench pack, so the numbers are the motor's, not the battery's
  const pts = [];
  for (let u = 0.05; u <= 1.0001; u += 0.05) {
    const r = rotorSet(motor, prop, 1, bat, u, 1, 0);
    const g = r.T / G * 1000, W = r.ib * r.vb;
    pts.push({ u, g, A: r.ib, im: r.im, W, eff: W > 0.5 ? g / W : 0, rpm: r.rpm, mach: r.tip / SOUND, V: r.vb });
  }
  return pts;
}

export function mountStand(el, { getDefaults, onUse }) {
  const pins = [];
  let sel = null;
  const motorOpts = P.MOTORS.map(m => `<option value="${m.id}">${m.name} · ${m.cells[0]}–${m.cells[1]}S · ${m.imax} A</option>`).join('');
  const propOpts = P.PROPS.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
  const cellOpts = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14].map(s => `<option value="${s}">${s}S · ${(s * 3.7).toFixed(1)} V nominal</option>`).join('');
  el.innerHTML = `<h2>Thrust stand</h2>
    <p>Bolt a motor and prop to the load cell and sweep the throttle on a stiff bench pack. Pin up to three setups to compare them. A bigger number isn't automatically better: look at grams per watt where your drone will actually hover.</p>
    <div class="st-pick">
      <label>Motor<select id="stMotor">${motorOpts}</select></label>
      <label>Prop<select id="stProp">${propOpts}</select></label>
      <label>Battery<select id="stCells">${cellOpts}</select></label>
    </div>
    <div class="st-main">
      <canvas id="stChart" width="760" height="420" aria-label="Efficiency versus thrust"></canvas>
      <div id="stTable"></div>
    </div>
    <div id="stWarn"></div>
    <div id="stPins"></div>
    <div class="btns"><button id="stPin">Pin for comparison</button><button id="stUse" class="primary">Use on my build</button><button id="stClose">Close</button></div>`;
  const $ = id => el.querySelector('#' + id);
  const read = () => {
    const motor = P.MOTORS.find(m => m.id === $('stMotor').value), prop = P.PROPS.find(p => p.id === $('stProp').value), cells = +$('stCells').value;
    return { motor, prop, cells, pts: sweep(motor, prop, cells) };
  };
  function draw() {
    sel = read();
    const d = getDefaults(), all = [...pins, sel];
    const cv = $('stChart'), c = cv.getContext('2d'), W = cv.width, H = cv.height, pad = { l: 56, r: 16, t: 14, b: 40 };
    c.clearRect(0, 0, W, H);
    const xmax = Math.max(...all.flatMap(s => s.pts.map(p => p.g))) * 1.05 || 1;
    const ymax = Math.max(...all.flatMap(s => s.pts.filter(p => p.u >= 0.15).map(p => p.eff))) * 1.12 || 1;
    const X = g => pad.l + g / xmax * (W - pad.l - pad.r), Y = e => H - pad.b - e / ymax * (H - pad.t - pad.b);
    c.strokeStyle = 'rgba(255,255,255,.14)'; c.lineWidth = 1; c.beginPath(); c.moveTo(pad.l, pad.t); c.lineTo(pad.l, H - pad.b); c.lineTo(W - pad.r, H - pad.b); c.stroke();
    c.fillStyle = '#8b97a3'; c.font = '17px JetBrains Mono, monospace';
    const gStep = [50, 100, 200, 250, 500, 1000, 2000, 5000].find(s => xmax / s <= 8) || 10000;
    for (let g = gStep; g < xmax; g += gStep) { c.fillText(String(g), X(g) - 14, H - pad.b + 20); c.strokeStyle = 'rgba(255,255,255,.05)'; c.beginPath(); c.moveTo(X(g), pad.t); c.lineTo(X(g), H - pad.b); c.stroke(); }
    for (let e = 1; e < ymax; e += ymax > 12 ? 4 : ymax > 6 ? 2 : 1) c.fillText(String(e), pad.l - 30, Y(e) + 6);
    c.fillText('thrust per motor (g)', W / 2 - 90, H - 6);
    c.save(); c.translate(16, H / 2 + 30); c.rotate(-Math.PI / 2); c.fillText('g / W', 0, 0); c.restore();
    // hover band of the current build
    if (d.hoverG) { c.fillStyle = 'rgba(91,227,154,.10)'; c.fillRect(X(d.hoverG * 0.85), pad.t, X(d.hoverG * 1.15) - X(d.hoverG * 0.85), H - pad.t - pad.b); c.fillStyle = '#5be39a'; c.fillText(`your hover ≈ ${fmt(d.hoverG)} g`, Math.min(X(d.hoverG) + 6, W - 220), pad.t + 18); }
    all.forEach((s, i) => {
      const col = COLS[i === all.length - 1 ? pins.length : i];
      c.strokeStyle = col; c.lineWidth = i === all.length - 1 ? 3.5 : 2.5; c.setLineDash(i === all.length - 1 ? [] : [8, 5]);
      c.beginPath(); s.pts.filter(p => p.u >= 0.15).forEach((p, k) => k ? c.lineTo(X(p.g), Y(p.eff)) : c.moveTo(X(p.g), Y(p.eff))); c.stroke(); c.setLineDash([]);
      const over = s.pts.find(p => p.im > s.motor.imax);
      if (over) { c.fillStyle = '#ff5d6c'; c.beginPath(); c.arc(X(over.g), Y(over.eff), 6, 0, 7); c.fill(); }
    });
    // table for the live setup
    const rows = [0.25, 0.5, 0.75, 1].map(u => sel.pts.find(p => Math.abs(p.u - u) < 0.01));
    $('stTable').innerHTML = `<table><tr><th>Throttle</th><th>Thrust</th><th>Current</th><th>Power</th><th>g/W</th><th>RPM</th><th>Tip</th></tr>${rows.map(p => `<tr><td>${fmt(p.u * 100)} %</td><td>${fmt(p.g)} g</td><td class="${p.im > sel.motor.imax ? 'bad' : ''}">${fmt(p.A, 1)} A</td><td>${fmt(p.W)} W</td><td>${fmt(p.eff, 2)}</td><td>${fmt(p.rpm / 1000, 1)}k</td><td class="${p.mach > 0.75 ? 'bad' : p.mach > 0.6 ? 'warn' : ''}">M ${fmt(p.mach, 2)}</td></tr>`).join('')}</table>`;
    const w = [], full = sel.pts[sel.pts.length - 1];
    if (sel.cells < sel.motor.cells[0] || sel.cells > sel.motor.cells[1]) w.push(`This motor is rated for ${sel.motor.cells[0]}–${sel.motor.cells[1]}S, not ${sel.cells}S.`);
    if (full.im > sel.motor.imax) { const at = sel.pts.find(p => p.im > sel.motor.imax); w.push(`Pulls ${fmt(full.im, 1)} A at full throttle, over the ${sel.motor.imax} A rating from ${fmt(at.u * 100)} % (red dot). It will cook in a punch-out.`); }
    if (full.mach > 0.75) w.push(`Prop tips reach Mach ${fmt(full.mach, 2)}: shock losses eat thrust and it gets very loud.`);
    if (full.g < 0.3 * (d.hoverG || 0)) w.push('Barely spins this prop: far too little thrust for your build.');
    if (d.hoverG && full.g > 0) { const hv = sel.pts.reduce((a, p) => Math.abs(p.g - d.hoverG) < Math.abs(a.g - d.hoverG) ? p : a); if (full.g >= d.hoverG) w.push(`<span class="okc">At your hover thrust: ${fmt(hv.u * 100)} % throttle, ${fmt(hv.A, 1)} A, ${fmt(hv.eff, 2)} g/W. Full throttle gives ${fmt(full.g / d.hoverG, 1)}× hover.</span>`); else w.push(`Can't even lift your build: ${fmt(full.g)} g at full throttle against ${fmt(d.hoverG)} g needed per motor.`); }
    $('stWarn').innerHTML = w.map(t => `<div class="iss">${t}</div>`).join('');
    $('stPins').innerHTML = pins.map((s, i) => `<span class="pin" style="border-color:${COLS[i]}"><i style="background:${COLS[i]}"></i>${s.motor.name} · ${s.prop.name} · ${s.cells}S <button data-i="${i}" aria-label="Unpin">×</button></span>`).join('') + `<span class="pin live" style="border-color:${COLS[pins.length]}"><i style="background:${COLS[pins.length]}"></i>live: ${sel.motor.name} · ${sel.prop.name} · ${sel.cells}S</span>`;
  }
  el.addEventListener('change', e => { if (e.target.matches('select')) draw(); });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'stPin') { if (pins.length >= 3) pins.shift(); pins.push(read()); draw(); }
    else if (b.id === 'stUse') onUse(sel.motor.id, sel.prop.id);
    else if (b.id === 'stClose') onUse(null);
    else if (b.dataset.i != null) { pins.splice(+b.dataset.i, 1); draw(); }
  });
  return {
    open() {
      const d = getDefaults();
      $('stMotor').value = d.motor || P.MOTORS[0].id; $('stProp').value = d.prop || P.PROPS[0].id;
      const cells = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14]; $('stCells').value = String(cells.reduce((a, s) => Math.abs(s - (d.cells || 4)) < Math.abs(a - (d.cells || 4)) ? s : a));
      draw();
    },
  };
}
