/* Circuit Lab — component models. Every part is drawn in its own frame: 1 unit = 1 grid square,
   origin at the part's position, already rotated/flipped. Leads (pin → body) are drawn by the board renderer
   from LEADS so they can carry voltage colour and current dots; these functions draw the bodies. */
(function (G) {
'use strict';
const { CHEM, LEDC, DMOD } = G.CL;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

// lead end points in local coordinates (where each pin's wire meets the body)
const L2 = (a, b = a) => [[-a, 0], [b, 0]];
const LEADS = {
  ground: [[0, 0.5]], battery: L2(1.45), supply: L2(1.6), acsrc: L2(1.25), resistor: L2(1.25), pot: [[-1.3, 0], [1.3, 0], [0, -0.85]],
  capacitor: [[-0.35, -0.15], [0.35, -0.15]], ecap: L2(1.15), inductor: L2(1.3), fuse: L2(1.35), diode: L2(0.9), zener: L2(0.9), led: [[-0.32, -0.55], [0.32, -0.55]],
  npn: [[-0.55, 0], [0.75, -0.55], [0.75, 0.55]], pnp: [[-0.55, 0], [0.75, -0.55], [0.75, 0.55]], nmos: [[-0.6, 0], [0.75, -0.9], [0.75, 0.9]], pmos: [[-0.6, 0], [0.75, -0.9], [0.75, 0.9]],
  switch: L2(1.15), button: L2(1.15), spdt: [[-1.15, 0], [1.15, -0.6], [1.15, 0.6]], relay: [[-1.9, -1], [-1.9, 1], [1.9, -1], [1.9, 1]], lamp: [[-0.35, -0.45], [0.35, -0.45]],
  motor: L2(1.75), voltmeter: L2(1.5), ammeter: L2(1.5), dff: [[-1.9, -1], [-1.9, 1], [1.9, -1], [1.9, 1]], logicsw: [[1.1, 0]], clock: [[1.1, 0]], probe: [[-0.75, 0]], hexdisp: [[-1.9, -3], [-1.9, -1], [-1.9, 1], [-1.9, 3]],
};
for (const g of ['not', 'buf']) LEADS[g] = [[-1.5, 0], [1.9, 0]];
for (const g of ['and', 'or', 'nand', 'nor', 'xor', 'xnor']) LEADS[g] = [[-1.4, -1], [-1.4, 1], [1.9, 0]];

// ---------- helpers ----------
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function lin(c, x1, y1, x2, y2, stops) { const g = c.createLinearGradient(x1, y1, x2, y2); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; }
function rad(c, x, y, r0, r1, stops) { const g = c.createRadialGradient(x, y, r0, x, y, r1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; }
// text that stays upright whatever the part's rotation
function upright(c, x, y, env, fn) { c.save(); c.translate(x, y); if (env.flip) c.scale(-1, 1); c.rotate(-env.rot * Math.PI / 2); fn(); c.restore(); }
function text(c, s, x, y, size, col, weight = 600, align = 'center', font = 'JetBrains Mono, monospace') { c.font = `${weight} ${size}px ${font}`; c.fillStyle = col; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(s, x, y); }
// heat: orange tint, then a glow; broken: charred
function hot(c, T, path) {
  if (T < 70) return;
  const a = clamp((T - 70) / 330, 0, 0.75);
  c.save(); path(); c.fillStyle = `rgba(255,${Math.round(110 - 60 * a)},30,${a})`; if (T > 250) { c.shadowColor = '#ff6a2a'; c.shadowBlur = 0.6 * Math.min(1, (T - 250) / 300) * 20; } c.fill(); c.restore();
}
function char(c, path, a = 0.72) { c.save(); path(); c.fillStyle = `rgba(18,12,8,${a})`; c.fill(); c.restore(); }
function shade(c, x, y, w, h) { // cylindrical shading overlay (vertical gradient)
  c.fillStyle = lin(c, 0, y, 0, y + h, [[0, 'rgba(255,255,255,.28)'], [0.35, 'rgba(255,255,255,.05)'], [0.7, 'rgba(0,0,0,.1)'], [1, 'rgba(0,0,0,.38)']]); c.fillRect(x, y, w, h);
}
const BANDS = ['#111', '#7a4a20', '#e02a2a', '#ff8a1f', '#f4d21f', '#28a745', '#2e6ae6', '#8a3fd1', '#8c8c8c', '#f2f2f2'];
function bands(R) { if (!(R > 0)) return [0, 0, 0]; let e = Math.floor(Math.log10(R)) - 1, d = Math.round(R / 10 ** e); if (d >= 100) { d = Math.round(d / 10); e++; } return [Math.floor(d / 10), d % 10, e]; }
const MULT = e => e >= 0 && e <= 9 ? BANDS[e] : e === -1 ? '#c9a227' : '#c0c0c0';
// blackbody-ish colour for a filament at Tk
function bb(Tk, a = 1) { const t = clamp((Tk - 800) / 2400, 0, 1); return `rgba(255,${Math.round(60 + 190 * t)},${Math.round(10 + 200 * t * t)},${a})`; }

const D = {};
D.ground = (c) => { c.strokeStyle = '#8b97a3'; c.lineWidth = 0.14; c.lineCap = 'round'; c.beginPath(); c.moveTo(-0.9, 0.55); c.lineTo(0.9, 0.55); c.moveTo(-0.58, 0.88); c.lineTo(0.58, 0.88); c.moveTo(-0.26, 1.2); c.lineTo(0.26, 1.2); c.stroke(); };

D.battery = (c, p, e) => {
  const ch = p.props.chem, st = p.st;
  const body = { AA: ['#1a1a1a', '#c8892e', 'AA 1.5V'], '9V': ['#1c2a44', '#e8b32b', '9V'], coin: ['#b9bec4', '#d7dbe0', '3V'], li: ['#2a8f5a', '#1f6b45', '3.7V'], lead: ['#1b1d20', '#2a2d31', '12V'] }[ch] || ['#333', '#555', ''];
  const path = () => rr(c, -1.45, -0.8, 2.9, 1.6, ch === 'lead' || ch === '9V' ? 0.18 : 0.75);
  if (ch === 'lead') {
    c.fillStyle = '#16181b'; path(); c.fill(); c.fillStyle = lin(c, 0, -0.8, 0, 0.8, [[0, '#3a3e44'], [1, '#111']]); rr(c, -1.45, -0.8, 2.9, 0.45, 0.18); c.fill();
    c.fillStyle = '#d33'; rr(c, -1.35, -0.25, 0.5, 0.5, 0.1); c.fill(); c.fillStyle = '#222'; rr(c, 0.85, -0.25, 0.5, 0.5, 0.1); c.fill();
  } else if (ch === '9V') {
    c.fillStyle = body[0]; path(); c.fill(); c.fillStyle = body[1]; c.fillRect(-0.55, -0.8, 0.9, 1.6); shade(c, -1.45, -0.8, 2.9, 1.6);
  } else {
    c.fillStyle = body[0]; path(); c.fill(); if (ch === 'AA') { c.fillStyle = body[1]; rr(c, -1.45, -0.8, 1.1, 1.6, 0.75); c.fill(); c.fillRect(-0.7, -0.8, 0.35, 1.6); }
    c.save(); path(); c.clip(); shade(c, -1.45, -0.8, 2.9, 1.6); c.restore();
    c.fillStyle = '#c9ccd0'; rr(c, -1.62, -0.28, 0.25, 0.56, 0.08); c.fill();
  }
  upright(c, 0, 0, e, () => { text(c, body[2], 0.15, 0, 0.5, ch === 'coin' ? '#222' : '#e8ecef'); });
  upright(c, -1.05, -1.1, e, () => text(c, '+', 0, 0, 0.7, '#ff6b6b', 700));
  hot(c, st.T, path);
  if (st.broken) char(c, path, st.broken === 'fire' ? 0.85 : 0.55);
};

D.supply = (c, p, e) => {
  const st = p.st;
  c.fillStyle = lin(c, 0, -2.4, 0, 0.9, [[0, '#3b4350'], [1, '#232830']]); rr(c, -1.8, -2.4, 3.6, 3.3, 0.25); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 0.05; c.stroke();
  upright(c, 0, -1.45, e, () => {
    c.fillStyle = '#0b0f0b'; rr(c, -1.45, -0.75, 2.9, 1.3, 0.12); c.fill();
    text(c, Math.abs(p.pinV[0] - p.pinV[1]).toFixed(Math.abs(p.pinV[0] - p.pinV[1]) < 10 ? 2 : 1) + 'V', -0.05, -0.33, 0.52, '#ff5a4a', 600);
    text(c, Math.abs(p.pinI[0]).toFixed(Math.abs(p.pinI[0]) < 10 ? 3 : 2) + 'A', -0.05, 0.25, 0.52, '#58d68d', 600);
    text(c, st.mode ? 'CC' : 'CV', 1.15, -0.33, 0.3, st.mode ? '#ffb340' : '#5d6873', 700);
  });
  for (const [x, col] of [[-1.25, '#e03a3a'], [1.25, '#202326']]) { c.fillStyle = rad(c, x - 0.08, -0.08, 0.02, 0.38, [[0, '#fff8'], [0.3, col], [1, col]]); c.beginPath(); c.arc(x, 0, 0.36, 0, TAU); c.fill(); }
};

D.acsrc = (c, p, e) => {
  const mains = p.props.Vpk > 60;
  c.fillStyle = rad(c, -0.3, -0.4, 0.1, 1.4, [[0, mains ? '#6b3b3b' : '#2f5f6b'], [1, mains ? '#2d1818' : '#14262c']]); c.beginPath(); c.arc(0, 0, 1.25, 0, TAU); c.fill();
  c.strokeStyle = mains ? '#ff6b5a' : '#3fe0bf'; c.lineWidth = 0.1; c.stroke();
  upright(c, 0, 0, e, () => {
    c.strokeStyle = mains ? '#ffb0a8' : '#9ff5e2'; c.lineWidth = 0.12; c.beginPath();
    for (let i = 0; i <= 24; i++) { const x = -0.75 + i / 24 * 1.5, ph = i / 24 * TAU, w = p.props.wave; const y = w === 'square' ? (Math.sin(ph) >= 0 ? -0.35 : 0.35) : w === 'tri' ? (Math.asin(Math.sin(ph)) / (Math.PI / 2)) * -0.35 : -0.35 * Math.sin(ph); i ? c.lineTo(x, y - 0.1) : c.moveTo(x, y - 0.1); }
    c.stroke(); text(c, mains ? '230V~' : (p.props.f >= 1000 ? (p.props.f / 1000) + 'kHz' : p.props.f + 'Hz'), 0, 0.62, 0.32, mains ? '#ffb0a8' : '#9ff5e2');
  });
};

D.resistor = (c, p, e) => {
  const st = p.st, path = () => { c.beginPath(); c.moveTo(-1.25, -0.32); c.quadraticCurveTo(-1.25, -0.48, -1.05, -0.48); c.lineTo(-0.75, -0.48); c.quadraticCurveTo(-0.6, -0.36, -0.45, -0.36); c.lineTo(0.45, -0.36); c.quadraticCurveTo(0.6, -0.36, 0.75, -0.48); c.lineTo(1.05, -0.48); c.quadraticCurveTo(1.25, -0.48, 1.25, -0.32); c.lineTo(1.25, 0.32); c.quadraticCurveTo(1.25, 0.48, 1.05, 0.48); c.lineTo(0.75, 0.48); c.quadraticCurveTo(0.6, 0.36, 0.45, 0.36); c.lineTo(-0.45, 0.36); c.quadraticCurveTo(-0.6, 0.36, -0.75, 0.48); c.lineTo(-1.05, 0.48); c.quadraticCurveTo(-1.25, 0.48, -1.25, 0.32); c.closePath(); };
  const big = p.props.Pmax >= 2;
  c.fillStyle = big ? '#d8d8d2' : '#d8be8e'; path(); c.fill();
  const [a, b, m] = bands(p.props.R);
  if (!big) { [[-0.82, BANDS[a]], [-0.3, BANDS[b]], [0.12, MULT(m)], [0.85, '#c9a227']].forEach(([x, col]) => { c.fillStyle = col; c.fillRect(x - 0.1, -0.5, 0.2, 1); }); }
  else upright(c, 0, 0, e, () => text(c, CL.eng(p.props.R, 'Ω', 2).replace(' ', ''), 0, 0, 0.42, '#333'));
  c.save(); path(); c.clip(); shade(c, -1.3, -0.5, 2.6, 1); c.restore();
  hot(c, st.T, path);
  if (st.broken) { char(c, path, 0.8); c.strokeStyle = '#000'; c.lineWidth = 0.08; c.beginPath(); c.moveTo(-0.1, -0.4); c.lineTo(0.05, 0); c.lineTo(-0.08, 0.4); c.stroke(); }
};

D.pot = (c, p, e) => {
  const path = () => rr(c, -1.3, -0.95, 2.6, 1.7, 0.2);
  c.fillStyle = lin(c, 0, -0.95, 0, 0.75, [[0, '#3a74d0'], [1, '#1f4a94']]); path(); c.fill();
  const a = -2.3 + 4.6 * p.props.pos;
  c.fillStyle = rad(c, -0.15, -0.25, 0.05, 0.75, [[0, '#ffffff'], [1, '#b8c0c8']]); c.beginPath(); c.arc(0, -0.1, 0.62, 0, TAU); c.fill();
  c.strokeStyle = '#334'; c.lineWidth = 0.12; c.beginPath(); c.moveTo(0, -0.1); c.lineTo(Math.sin(a) * 0.55, -0.1 - Math.cos(a) * 0.55); c.stroke();
  hot(c, p.st.T, path); if (p.st.broken) char(c, path);
};

D.capacitor = (c, p, e) => {
  const st = p.st, path = () => { c.beginPath(); c.ellipse(0, -0.45, 0.72, 0.62, 0, 0, TAU); };
  c.fillStyle = rad(c, -0.2, -0.65, 0.05, 0.8, [[0, '#f2b65a'], [1, '#b66a1c']]); path(); c.fill();
  const code = (() => { const pf = p.props.C * 1e12, ex = Math.max(0, Math.floor(Math.log10(pf)) - 1); return String(Math.round(pf / 10 ** ex)).slice(0, 2) + ex; })();
  upright(c, 0, -0.45, e, () => text(c, code, 0, 0, 0.36, '#4a2a08'));
  hot(c, st.T, path);
  if (st.broken) { char(c, path, 0.6); c.strokeStyle = '#140a04'; c.lineWidth = 0.07; c.beginPath(); c.moveTo(-0.5, -0.8); c.lineTo(-0.05, -0.4); c.lineTo(0.15, -0.6); c.lineTo(0.55, -0.05); c.stroke(); }
};

D.ecap = (c, p, e) => {
  const st = p.st, b = st.broken === 'exploded', bul = st.broken ? 0 : clamp((st.T - 70) / 55, 0, 1) * 0.18;
  const big = p.props.Vmax >= 100, col = big ? '#2b2f6b' : '#243f99';
  const h = 0.9 + bul, path = () => { c.beginPath(); c.moveTo(-1.15, -0.9); c.lineTo(0.95, -0.9); c.quadraticCurveTo(1.15 + bul * 2, 0, 0.95, 0.9); c.lineTo(-1.15, 0.9); c.quadraticCurveTo(-1.25, 0, -1.15, -0.9); c.closePath(); };
  c.save(); c.scale(1, h / 0.9);
  c.fillStyle = col; path(); c.fill();
  c.fillStyle = '#c8d0dc'; c.fillRect(0.55, -0.9, 0.32, 1.8);                     // − stripe
  c.fillStyle = col; for (let y = -0.7; y < 0.8; y += 0.45) c.fillRect(0.66, y, 0.1, 0.18);
  c.save(); path(); c.clip(); shade(c, -1.3, -0.9, 2.6, 1.8); c.restore();
  c.fillStyle = b ? '#2a2520' : '#c3c9d1'; c.fillRect(0.95, -0.82, 0.22 + bul, 1.64);      // aluminium top (vent)
  if (!b) { c.strokeStyle = 'rgba(60,60,70,.7)'; c.lineWidth = 0.05; c.beginPath(); c.moveTo(1.06 + bul / 2, -0.5); c.lineTo(1.06 + bul / 2, 0.5); c.stroke(); }
  hot(c, st.T, path);
  if (b) { char(c, path, 0.7); c.fillStyle = '#e9e1cf'; for (let i = 0; i < 6; i++) { const yy = -0.7 + i * 0.28; c.fillRect(1.0 + (i % 2) * 0.15, yy, 0.35, 0.08); } }
  c.restore();
  upright(c, -0.2, 0, e, () => text(c, (p.props.C >= 1e-3 ? Math.round(p.props.C * 1e6) : +(p.props.C * 1e6).toPrecision(2)) + 'µ', 0, -0.18, 0.36, '#dfe6ff', 600));
  upright(c, -0.2, 0, e, () => text(c, p.props.Vmax + 'V', 0, 0.24, 0.3, '#b8c4ee', 500));
};

D.inductor = (c, p, e) => {
  const st = p.st, path = () => rr(c, -1.3, -0.65, 2.6, 1.0, 0.25);
  c.fillStyle = '#2a2a2e'; rr(c, -1.3, -0.3, 2.6, 0.3, 0.1); c.fill();
  for (let i = 0; i < 9; i++) { const x = -1.15 + i * 0.29; c.fillStyle = lin(c, x - 0.15, 0, x + 0.15, 0, [[0, '#7a3c12'], [0.45, '#f0a25a'], [1, '#8a4515']]); rr(c, x - 0.14, -0.62, 0.27, 0.94, 0.12); c.fill(); }
  hot(c, st.T, path); if (st.broken) char(c, path);
};

D.fuse = (c, p, e) => {
  const st = p.st, b = st.broken;
  c.fillStyle = b ? 'rgba(70,55,40,.75)' : 'rgba(190,225,255,.22)'; rr(c, -1, -0.42, 2, 0.84, 0.2); c.fill();
  c.strokeStyle = 'rgba(220,240,255,.5)'; c.lineWidth = 0.05; c.stroke();
  c.strokeStyle = b ? '#5a3a22' : (st.th > 0.8 ? bb(1200 + 1600 * clamp(st.th / 2, 0, 1)) : '#c8ccd2'); c.lineWidth = p.props.kind === 'slow' ? 0.1 : 0.06;
  c.beginPath(); if (b) { c.moveTo(-1, 0); c.lineTo(-0.3, 0.05); c.moveTo(0.3, -0.05); c.lineTo(1, 0); } else if (p.props.kind === 'slow') { c.moveTo(-1, 0); for (let i = 0; i <= 12; i++) c.lineTo(-0.7 + i * 0.117, 0.18 * Math.sin(i * 1.6)); c.lineTo(1, 0); } else { c.moveTo(-1, 0); c.lineTo(1, 0); } c.stroke();
  for (const x of [-1.35, 0.95]) { c.fillStyle = lin(c, 0, -0.45, 0, 0.45, [[0, '#f2f4f6'], [0.5, '#9aa2ab'], [1, '#5c636b']]); rr(c, x, -0.45, 0.4, 0.9, 0.08); c.fill(); }
};

function diodeBody(c, p, body, band, bandW = 0.16) {
  const path = () => rr(c, -0.9, -0.36, 1.8, 0.72, 0.3);
  c.fillStyle = body; path(); c.fill(); c.fillStyle = band; c.fillRect(0.42, -0.36, bandW, 0.72);
  c.save(); path(); c.clip(); shade(c, -0.9, -0.36, 1.8, 0.72); c.restore();
  hot(c, p.st.T, path); if (p.st.broken) char(c, path, 0.6);
}
D.diode = (c, p) => { const m = p.props.model; m === '1N4148' ? diodeBody(c, p, 'rgba(232,120,60,.9)', '#111', 0.14) : diodeBody(c, p, '#18191b', '#b9bfc6', 0.2); };
D.zener = (c, p) => diodeBody(c, p, 'rgba(240,150,70,.92)', '#222', 0.14);

D.led = (c, p, e) => {
  const st = p.st, col = LEDC[p.props.color].c, lum = st.broken ? 0 : clamp(st.lum || 0, 0, 3);
  if (lum > 0.02) { c.save(); c.globalCompositeOperation = 'lighter'; const R = 1.3 + 1.6 * Math.sqrt(Math.min(lum, 2)); c.fillStyle = rad(c, 0, -1.25, 0.1, R, [[0, col + 'cc'], [0.25, col + '55'], [1, col + '00']]); c.beginPath(); c.arc(0, -1.25, R, 0, TAU); c.fill(); c.restore(); }
  const path = () => { c.beginPath(); c.moveTo(-0.5, -0.55); c.lineTo(-0.5, -1.35); c.arc(0, -1.35, 0.5, Math.PI, 0); c.lineTo(0.5, -0.55); c.closePath(); };
  c.fillStyle = st.broken ? '#2b2522' : col; c.globalAlpha = st.broken ? 1 : 0.45 + 0.55 * Math.min(1, lum); path(); c.fill(); c.globalAlpha = 1;
  c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.ellipse(-0.18, -1.45, 0.12, 0.3, 0, 0, TAU); c.fill();
  c.fillStyle = st.broken ? '#1d1916' : col; c.globalAlpha = 0.85; rr(c, -0.62, -0.62, 1.24, 0.16, 0.05); c.fill(); c.globalAlpha = 1;
  if (lum > 0.05) { c.fillStyle = `rgba(255,255,255,${clamp(lum * 0.6, 0, 0.9)})`; c.beginPath(); c.arc(0, -1.3, 0.18 + 0.1 * Math.min(1, lum), 0, TAU); c.fill(); }
  hot(c, st.T, path);
  if (st.broken) { c.fillStyle = '#000'; c.beginPath(); c.arc(0.05, -1.2, 0.18, 0, TAU); c.fill(); }
};

function to92(c, p, e, name) {
  const path = () => { c.beginPath(); c.moveTo(-0.55, -0.95); c.lineTo(-0.55, 0.95); c.arc(-0.55, 0, 0.95, Math.PI / 2, -Math.PI / 2, true); c.closePath(); };
  c.save(); c.translate(0.55, 0); c.fillStyle = '#1c1d20'; c.beginPath(); c.moveTo(-0.55, -0.95); c.lineTo(-0.55, 0.95); c.arc(-0.55, 0, 0.95, Math.PI / 2, -Math.PI / 2, true); c.closePath(); c.fill();
  c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(-0.6, -0.95, 0.12, 1.9); c.restore();
  upright(c, 0.25, 0, e, () => text(c, name, 0, 0, 0.28, '#aab3bd', 500));
  c.save(); c.translate(0.55, 0); hot(c, p.st.T, path); if (p.st.broken) char(c, path, 0.5); c.restore();
}
D.npn = (c, p, e) => to92(c, p, e, '2N3904');
D.pnp = (c, p, e) => to92(c, p, e, '2N3906');
function to220(c, p, e, name) {
  c.fillStyle = lin(c, 0, -1.4, 0, 1.4, [[0, '#d9dde2'], [0.5, '#9aa2ab'], [1, '#c9ced4']]); rr(c, 0.05, -1.35, 1.3, 2.7, 0.12); c.fill();
  c.fillStyle = '#0b0d10'; c.beginPath(); c.arc(1.0, 0, 0.26, 0, TAU); c.fill();
  const path = () => rr(c, -0.65, -1.15, 1.25, 2.3, 0.1);
  c.fillStyle = '#17181b'; path(); c.fill();
  upright(c, -0.05, 0, e, () => text(c, name, 0, 0, 0.27, '#aab3bd', 500));
  hot(c, p.st.T, path); if (p.st.broken) char(c, path, 0.5);
}
D.nmos = (c, p, e) => to220(c, p, e, 'IRFZ44');
D.pmos = (c, p, e) => to220(c, p, e, 'IRF9540');

function contactsArc(c, x1, y1, x2, y2, st) {
  if (!st.arc) return;
  c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgba(190,210,255,.95)'; c.lineWidth = 0.08; c.shadowColor = '#9cc2ff'; c.shadowBlur = 12;
  c.beginPath(); c.moveTo(x1, y1); const n = 6; for (let i = 1; i < n; i++) c.lineTo(x1 + (x2 - x1) * i / n + (Math.random() - 0.5) * 0.3, y1 + (y2 - y1) * i / n + (Math.random() - 0.5) * 0.3); c.lineTo(x2, y2); c.stroke(); c.restore();
}
D.switch = (c, p) => {
  c.fillStyle = lin(c, 0, -0.5, 0, 0.5, [[0, '#3a3f46'], [1, '#1d2025']]); rr(c, -1.15, -0.45, 2.3, 0.9, 0.18); c.fill();
  c.fillStyle = '#c9ccd0'; c.beginPath(); c.arc(-0.95, 0, 0.14, 0, TAU); c.arc(0.95, 0, 0.14, 0, TAU); c.fill();
  const on = p.props.on, a = on ? 0 : -0.5;
  c.save(); c.translate(-0.95, 0); c.rotate(a); c.strokeStyle = lin(c, 0, -0.1, 0, 0.1, [[0, '#f4f6f8'], [1, '#8c949c']]); c.lineWidth = 0.2; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, 0); c.lineTo(1.9, 0); c.stroke(); c.restore();
  c.fillStyle = on ? '#5be39a' : '#ff6b5a'; c.beginPath(); c.arc(0, 0.85, 0.1, 0, TAU); c.fill();
  contactsArc(c, 0.75, -0.3, 0.95, 0, p.st);
};
D.button = (c, p) => {
  c.fillStyle = '#1d2025'; rr(c, -1.15, -0.5, 2.3, 1, 0.15); c.fill();
  c.fillStyle = '#c9ccd0'; c.beginPath(); c.arc(-0.95, 0, 0.13, 0, TAU); c.arc(0.95, 0, 0.13, 0, TAU); c.fill();
  const on = p.props.on;
  c.fillStyle = rad(c, -0.15, on ? -0.35 : -0.6, 0.05, 0.7, [[0, '#ff8b80'], [1, '#b01e14']]); c.beginPath(); c.ellipse(0, on ? -0.3 : -0.55, 0.62, on ? 0.42 : 0.5, 0, 0, TAU); c.fill();
  contactsArc(c, -0.6, 0, 0.6, 0, p.st);
};
D.spdt = (c, p, e) => {
  c.fillStyle = lin(c, 0, -1, 0, 1, [[0, '#3a3f46'], [1, '#1d2025']]); rr(c, -1.15, -1.05, 2.3, 2.1, 0.2); c.fill();
  c.fillStyle = '#0d0f12'; rr(c, -0.25, -0.8, 0.5, 1.6, 0.15); c.fill();
  c.fillStyle = lin(c, 0, 0, 0, 1, [[0, '#f4f6f8'], [1, '#9aa2ab']]); rr(c, -0.22, p.props.on ? 0.05 : -0.75, 0.44, 0.7, 0.1); c.fill();
  upright(c, 0.75, -0.6, e, () => text(c, 'A', 0, 0, 0.32, p.props.on ? '#5d6873' : '#e8ecef'));
  upright(c, 0.75, 0.6, e, () => text(c, 'B', 0, 0, 0.32, p.props.on ? '#e8ecef' : '#5d6873'));
  contactsArc(c, 0.4, 0, 1.15, p.props.on ? -0.6 : 0.6, p.st);
};
D.relay = (c, p, e) => {
  const st = p.st, path = () => rr(c, -1.9, -1.75, 3.8, 3.5, 0.2);
  c.fillStyle = lin(c, 0, -1.75, 0, 1.75, [[0, '#3a7be6'], [1, '#1f4fb0']]); path(); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 0.05; c.stroke();
  upright(c, 0, 0, e, () => { text(c, 'RELAY', 0, -0.95, 0.38, '#dbe7ff', 700); text(c, p.props.Vc + 'VDC', 0, -0.45, 0.32, '#b9cdf5', 500); });
  // coil and contact sketch
  c.strokeStyle = '#e8b86a'; c.lineWidth = 0.08; c.beginPath(); for (let i = 0; i <= 16; i++) { const y = -0.6 + i * 0.075 + 0.6; c.lineTo(-1.25 + 0.15 * Math.sin(i * 1.6), y); } c.stroke();
  c.strokeStyle = '#e8ecef'; c.lineWidth = 0.1; c.lineCap = 'round'; c.beginPath(); c.moveTo(1.1, 0.25); c.lineTo(st.on ? 1.55 : 1.55, st.on ? 1.0 : 0.6); c.stroke();
  c.fillStyle = st.on ? '#ff5a4a' : '#40202a'; c.beginPath(); c.arc(1.3, -1.25, 0.16, 0, TAU); c.fill();
  contactsArc(c, 1.55, 0.6, 1.55, 1, st);
  hot(c, st.T, path); if (st.broken) char(c, path, 0.5);
};

D.lamp = (c, p, e) => {
  const st = p.st, lum = clamp(st.lum || 0, 0, 3);
  if (lum > 0.01) { c.save(); c.globalCompositeOperation = 'lighter'; const R = 1.5 + 2.4 * Math.sqrt(Math.min(lum, 2)); c.fillStyle = rad(c, 0, -1.6, 0.1, R, [[0, bb(st.Tk, 0.9)], [0.3, bb(st.Tk, 0.35)], [1, bb(st.Tk, 0)]]); c.beginPath(); c.arc(0, -1.6, R, 0, TAU); c.fill(); c.restore(); }
  c.fillStyle = lin(c, -0.5, 0, 0.5, 0, [[0, '#8a7a4a'], [0.5, '#e8d9a4'], [1, '#7a6a3a']]); rr(c, -0.5, -0.9, 1, 0.5, 0.08); c.fill();
  c.strokeStyle = 'rgba(80,60,20,.7)'; c.lineWidth = 0.05; for (let y = -0.82; y < -0.45; y += 0.12) { c.beginPath(); c.moveTo(-0.5, y); c.lineTo(0.5, y + 0.05); c.stroke(); }
  c.fillStyle = st.broken ? 'rgba(120,110,100,.35)' : `rgba(230,240,255,${0.18 + 0.2 * Math.min(1, lum)})`; c.beginPath(); c.arc(0, -1.75, 0.95, 0.75 * Math.PI, 0.25 * Math.PI); c.lineTo(0.42, -0.9); c.lineTo(-0.42, -0.9); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(230,240,255,.45)'; c.lineWidth = 0.05; c.stroke();
  c.strokeStyle = st.Tk > 900 ? bb(st.Tk) : '#7c6f60'; c.lineWidth = 0.07; c.beginPath(); c.moveTo(-0.2, -0.95); c.lineTo(-0.25, -1.75);
  if (!st.broken) { for (let i = 0; i <= 8; i++) c.lineTo(-0.25 + i * 0.0625, -1.75 - (i % 2 ? 0.14 : 0)); } else c.lineTo(-0.12, -1.9);
  c.moveTo(0.25, -1.75); c.lineTo(0.2, -0.95); c.stroke();
};

D.motor = (c, p, e) => {
  const st = p.st, rot = p.props.rotor;
  c.fillStyle = lin(c, -1.7, 0, 1.7, 0, [[0, '#7c848c'], [0.45, '#e9edf1'], [1, '#6c747c']]); c.beginPath(); c.arc(0, 0, 1.7, 0, TAU); c.fill();
  c.strokeStyle = '#4a5056'; c.lineWidth = 0.06; c.stroke();
  c.fillStyle = '#d33'; c.beginPath(); c.arc(-1.35, 0, 0.12, 0, TAU); c.fill();
  const path = () => { c.beginPath(); c.arc(0, 0, 1.7, 0, TAU); };
  hot(c, st.T, path); if (st.broken) char(c, path, 0.45);
  const a = st.ang || 0, w = Math.abs(st.w || 0), blur = clamp(w / 400, 0, 0.85);
  c.save(); c.rotate(a);
  if (st.rotorGone) { c.fillStyle = '#555'; c.beginPath(); c.arc(0, 0, 0.35, 0, TAU); c.fill(); c.strokeStyle = '#333'; c.lineWidth = 0.12; for (let k = 0; k < 3; k++) { c.rotate(TAU / 3); c.beginPath(); c.moveTo(0.3, 0); c.lineTo(0.6, 0.1); c.stroke(); } }
  else if (rot === 'fan') {
    const cols = ['#ff4f9a', '#4fb6ff', '#ffc857', '#5be39a'];
    for (let k = 0; k < 4; k++) { c.save(); c.rotate(k * TAU / 4); c.fillStyle = cols[k]; c.globalAlpha = 1 - blur * 0.8; c.beginPath(); c.moveTo(0.2, -0.15); c.quadraticCurveTo(1.6, -0.9, 2.1, -0.15); c.quadraticCurveTo(1.5, 0.45, 0.2, 0.2); c.closePath(); c.fill(); c.restore(); }
    if (blur > 0.05) { c.globalAlpha = blur * 0.55; c.fillStyle = rad(c, 0, 0, 0.2, 2.15, [[0, 'rgba(255,255,255,.4)'], [1, 'rgba(200,210,230,.1)']]); c.beginPath(); c.arc(0, 0, 2.15, 0, TAU); c.fill(); c.globalAlpha = 1; }
    c.fillStyle = '#2a2d31'; c.beginPath(); c.arc(0, 0, 0.32, 0, TAU); c.fill();
  } else if (rot === 'wheel') {
    c.fillStyle = '#ff9f43'; c.beginPath(); for (let k = 0; k < 24; k++) { const r = k % 2 ? 1.15 : 1.4, t = k / 24 * TAU; c.lineTo(Math.cos(t) * r, Math.sin(t) * r); } c.closePath(); c.fill();
    c.fillStyle = '#7a4a1a'; for (let k = 0; k < 4; k++) { const t = k / 4 * TAU; c.beginPath(); c.arc(Math.cos(t) * 0.65, Math.sin(t) * 0.65, 0.2, 0, TAU); c.fill(); }
    if (blur > 0.1) { c.globalAlpha = blur * 0.6; c.fillStyle = '#ffb870'; c.beginPath(); c.arc(0, 0, 1.4, 0, TAU); c.fill(); c.globalAlpha = 1; }
    c.fillStyle = '#333'; c.beginPath(); c.arc(0, 0, 0.25, 0, TAU); c.fill();
  } else {
    c.fillStyle = rad(c, -0.3, -0.3, 0.2, 1.5, [[0, '#5a6068'], [1, '#22262b']]); c.beginPath(); c.arc(0, 0, 1.45, 0, TAU); c.fill();
    c.fillStyle = '#ffc857'; c.fillRect(0.6, -0.12, 0.75, 0.24);
    c.fillStyle = '#111'; c.beginPath(); c.arc(0, 0, 0.25, 0, TAU); c.fill();
  }
  c.restore();
  if (p.props.jam && !st.rotorGone) { c.strokeStyle = '#ff6b5a'; c.lineWidth = 0.14; c.beginPath(); c.moveTo(1.1, -1.6); c.lineTo(2.3, -0.4); c.stroke(); }
};

function meter(c, p, e, unit) {
  const st = p.st, r = G.CL.DEFS[p.type].reading(p);
  c.fillStyle = lin(c, 0, -2.4, 0, 0.7, [[0, '#ffd23f'], [1, '#e0a81a']]); rr(c, -1.6, -2.35, 3.2, 3.0, 0.4); c.fill();
  c.fillStyle = '#26292e'; rr(c, -1.45, -2.2, 2.9, 2.7, 0.3); c.fill();
  upright(c, 0, -1.4, e, () => {
    c.fillStyle = '#b9c7a6'; rr(c, -1.25, -0.5, 2.5, 0.95, 0.1); c.fill();
    const s = st.broken ? 'FUSE' : (Math.abs(r) < (unit === 'A' ? 2e-6 : 2e-4) ? '0.000' : CL.eng(r, '', 4).replace(' ', '')) + unit;
    text(c, s, 0, 0, 0.5, '#20251c', 600);
    text(c, p.props.mode === 'ac' ? 'AC' : 'DC', 0.95, -0.32, 0.22, '#3b4232', 700);
  });
  c.fillStyle = '#c03030'; c.beginPath(); c.arc(-1.05, 0, 0.2, 0, TAU); c.fill(); c.fillStyle = '#111'; c.beginPath(); c.arc(1.05, 0, 0.2, 0, TAU); c.fill();
  upright(c, 0, 0.05, e, () => text(c, unit === 'V' ? 'V Ω' : 'A', 0, 0, 0.3, '#8b97a3', 600));
}
D.voltmeter = (c, p, e) => meter(c, p, e, 'V');
D.ammeter = (c, p, e) => meter(c, p, e, 'A');

const GCOL = { and: '#4fb6ff', or: '#5be39a', not: '#ff9f43', buf: '#8b97a3', nand: '#b38cff', nor: '#3fe0bf', xor: '#ff4f9a', xnor: '#ffc857' };
function gateShape(c, t) {
  c.beginPath();
  if (t === 'not' || t === 'buf') { c.moveTo(-1.5, -1.2); c.lineTo(1.1, 0); c.lineTo(-1.5, 1.2); c.closePath(); return; }
  if (t === 'and' || t === 'nand') { c.moveTo(-1.4, -1.4); c.lineTo(0, -1.4); c.arc(0, 0, 1.4, -Math.PI / 2, Math.PI / 2); c.lineTo(-1.4, 1.4); c.closePath(); return; }
  c.moveTo(-1.5, -1.4); c.quadraticCurveTo(0.2, -1.45, 1.5, 0); c.quadraticCurveTo(0.2, 1.45, -1.5, 1.4); c.quadraticCurveTo(-0.9, 0, -1.5, -1.4); c.closePath();
}
function gate(c, p, e) {
  const t = p.type, col = GCOL[t], st = p.st, bub = ['not', 'nand', 'nor', 'xnor'].includes(t);
  c.save(); c.shadowColor = st.out && !st.broken ? col : 'transparent'; c.shadowBlur = st.out ? 10 : 0;
  c.fillStyle = lin(c, 0, -1.4, 0, 1.4, [[0, col], [1, col + '99']]); gateShape(c, t); c.fill(); c.restore();
  c.strokeStyle = 'rgba(11,13,16,.55)'; c.lineWidth = 0.08; gateShape(c, t); c.stroke();
  if (t === 'xor' || t === 'xnor') { c.strokeStyle = col; c.lineWidth = 0.12; c.beginPath(); c.moveTo(-1.85, -1.4); c.quadraticCurveTo(-1.25, 0, -1.85, 1.4); c.stroke(); }
  const ox = t === 'not' || t === 'buf' ? 1.1 : (t === 'and' || t === 'nand') ? 1.4 : 1.5;
  if (bub) { c.fillStyle = '#0b0d10'; c.strokeStyle = col; c.lineWidth = 0.1; c.beginPath(); c.arc(ox + 0.2, 0, 0.2, 0, TAU); c.fill(); c.stroke(); }
  upright(c, t === 'not' || t === 'buf' ? -0.55 : -0.25, 0, e, () => text(c, t.toUpperCase(), 0, 0, 0.42, '#0b0d10', 700));
  hot(c, st.T, () => gateShape(c, t)); if (st.broken) char(c, () => gateShape(c, t), 0.6);
}
for (const g of Object.keys(GCOL)) D[g] = gate;
function chip(c, w, h) { c.fillStyle = lin(c, 0, -h, 0, h, [[0, '#2b3038'], [1, '#16191e']]); rr(c, -w, -h, 2 * w, 2 * h, 0.15); c.fill(); c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 0.05; c.stroke(); }
D.dff = (c, p, e) => {
  chip(c, 1.9, 1.9); const st = p.st;
  upright(c, 0, 0, e, () => {
    text(c, 'D', -1.45, -1, 0.4, '#e8ecef', 600, 'left'); text(c, 'Q', 1.45, -1, 0.4, st.q ? '#5be39a' : '#e8ecef', 600, 'right'); text(c, 'Q̄', 1.45, 1, 0.4, !st.q ? '#5be39a' : '#e8ecef', 600, 'right');
    text(c, 'DFF', 0, 0, 0.34, '#8b97a3', 700);
  });
  c.strokeStyle = '#e8ecef'; c.lineWidth = 0.07; c.beginPath(); c.moveTo(-1.9, 0.7); c.lineTo(-1.5, 1); c.lineTo(-1.9, 1.3); c.stroke();
  hot(c, st.T, () => rr(c, -1.9, -1.9, 3.8, 3.8, 0.15)); if (st.broken) char(c, () => rr(c, -1.9, -1.9, 3.8, 3.8, 0.15), 0.6);
};
D.logicsw = (c, p, e) => {
  const on = p.props.on; chip(c, 1.1, 0.75); c.translate(-0.15, 0);
  c.fillStyle = '#0d0f12'; rr(c, -0.75, -0.35, 1.2, 0.7, 0.3); c.fill();
  c.fillStyle = on ? '#5be39a' : '#5d6873'; c.beginPath(); c.arc(on ? 0.1 : -0.4, 0, 0.27, 0, TAU); c.fill();
  upright(c, 0.75, 0, e, () => text(c, on ? '1' : '0', 0, 0, 0.42, on ? '#5be39a' : '#8b97a3', 700));
};
D.clock = (c, p, e, env) => {
  chip(c, 1.1, 0.75); const hiOn = p.pinV[0] > 2.5;
  upright(c, -0.15, 0, e, () => { c.strokeStyle = hiOn ? '#ffc857' : '#8b97a3'; c.lineWidth = 0.09; c.beginPath(); c.moveTo(-0.75, 0.3); c.lineTo(-0.45, 0.3); c.lineTo(-0.45, -0.3); c.lineTo(-0.05, -0.3); c.lineTo(-0.05, 0.3); c.lineTo(0.35, 0.3); c.lineTo(0.35, -0.3); c.lineTo(0.55, -0.3); c.stroke(); });
  c.fillStyle = hiOn ? '#ffc857' : '#3a3220'; c.beginPath(); c.arc(0.75, -0.45, 0.12, 0, TAU); c.fill();
};
D.probe = (c, p, e) => {
  const lv = p.st.lv, col = lv === 1 ? '#5be39a' : lv === 0 ? '#ff6b5a' : '#8b97a3';
  if (lv === 1) { c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = rad(c, 0, 0, 0.2, 1.6, [[0, 'rgba(91,227,154,.6)'], [1, 'rgba(91,227,154,0)']]); c.beginPath(); c.arc(0, 0, 1.6, 0, TAU); c.fill(); c.restore(); }
  c.fillStyle = '#1d2025'; c.beginPath(); c.arc(0, 0, 0.78, 0, TAU); c.fill();
  c.fillStyle = lv === 1 ? col : lv === 0 ? '#4a1f1b' : '#2e3740'; c.beginPath(); c.arc(0, 0, 0.6, 0, TAU); c.fill();
  upright(c, 0, 0, e, () => text(c, lv === 1 ? '1' : lv === 0 ? '0' : '?', 0, 0.02, 0.62, lv === 1 ? '#0b0d10' : col, 700));
};
const SEG = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71];
D.hexdisp = (c, p, e) => {
  chip(c, 1.9, 3.9);
  upright(c, 0, 0, e, () => {
    const m = SEG[p.st.n || 0], on = '#ff3b30', off = 'rgba(255,59,48,.08)', w = 1.1, h = 1.5, t = 0.26;
    const seg = (k, x, y, horiz) => { c.fillStyle = (m >> k) & 1 ? on : off; if ((m >> k) & 1) { c.shadowColor = on; c.shadowBlur = 8; } else c.shadowBlur = 0; c.beginPath(); if (horiz) { c.moveTo(x - w / 2 + t / 2, y); c.lineTo(x - w / 2 + t, y - t / 2); c.lineTo(x + w / 2 - t, y - t / 2); c.lineTo(x + w / 2 - t / 2, y); c.lineTo(x + w / 2 - t, y + t / 2); c.lineTo(x - w / 2 + t, y + t / 2); } else { c.moveTo(x, y - h / 2 + t / 2); c.lineTo(x + t / 2, y - h / 2 + t); c.lineTo(x + t / 2, y + h / 2 - t); c.lineTo(x, y + h / 2 - t / 2); c.lineTo(x - t / 2, y + h / 2 - t); c.lineTo(x - t / 2, y - h / 2 + t); } c.closePath(); c.fill(); };
    const ox = 0.25; seg(0, ox, -h, 1); seg(1, ox + w / 2, -h / 2, 0); seg(2, ox + w / 2, h / 2, 0); seg(3, ox, h, 1); seg(4, ox - w / 2, h / 2, 0); seg(5, ox - w / 2, -h / 2, 0); seg(6, ox, 0, 1); c.shadowBlur = 0;
  });
  [1, 2, 4, 8].forEach((wgt, k) => upright(c, -1.55, -3 + 2 * k, e, () => text(c, String(wgt), 0, 0, 0.32, '#8b97a3', 600)));
};

// short value text shown beside a part's label
function valueText(p) {
  const P = p.props, e = CL.eng;
  switch (p.type) {
    case 'battery': return CHEM[P.chem].name;
    case 'supply': return P.V + ' V / ' + e(P.Ilim, 'A');
    case 'acsrc': return e(P.Vpk, 'V') + 'pk ' + e(P.f, 'Hz');
    case 'resistor': return e(P.R, 'Ω');
    case 'pot': return e(P.R, 'Ω');
    case 'capacitor': return e(P.C, 'F');
    case 'ecap': return e(P.C, 'F') + ' ' + P.Vmax + ' V';
    case 'inductor': return e(P.L, 'H');
    case 'fuse': return e(P.I, 'A') + (P.kind === 'slow' ? ' T' : ' F');
    case 'diode': return P.model;
    case 'zener': return P.Vz + ' V';
    case 'led': return P.color;
    case 'lamp': return P.V + ' V ' + P.P + ' W';
    case 'motor': return P.V + ' V';
    case 'relay': return P.Vc + ' V coil';
    case 'clock': return e(P.f, 'Hz') + (P.duty !== 0.5 ? ' ' + Math.round(P.duty * 100) + '%' : '');
    default: return '';
  }
}

G.CLD = { D, LEADS, valueText, rr, text, GCOL, bb };
})(window);
