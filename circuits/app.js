/* Circuit Lab — editor, board renderer, inspector, oscilloscope, effects and sound. */
(() => {
'use strict';
const { DEFS, Engine, eng, parseEng } = CL;
const { D, LEADS, valueText } = CLD;
const { EX, autoLabel } = CLX;
const $ = id => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const E = new Engine();

// ---------- state ----------
const S = { tool: 'select', placing: null, ghostRot: 0, sel: null, hover: null, drag: null, chain: null, paused: false, speed: 1, colors: true, dots: true, labels: true, sound: true, ex: 'led', win: 1, rtf: 1, mouse: null, shake: 0 };
const view = { ox: 0, oy: 0, z: 26 };
let nextId = 1;
const newId = pre => { let id; do id = pre + (nextId++); while (E.parts.some(p => p.id === id) || E.wires.some(w => w.id === id)); return id; };

// ---------- geometry ----------
const toLocal = (p, x, y) => { let dx = x - p.x, dy = y - p.y; for (let r = 0; r < (p.rot & 3); r++) { const t = dx; dx = dy; dy = -t; } if (p.flip) dx = -dx; return [dx, dy]; };
const toWorld = (p, lx, ly) => { let x = p.flip ? -lx : lx, y = ly; for (let r = 0; r < (p.rot & 3); r++) { const t = x; x = -y; y = t; } return [p.x + x, p.y + y]; };
const W2S = (x, y) => [x * view.z + view.ox, y * view.z + view.oy];
const S2W = (sx, sy) => [(sx - view.ox) / view.z, (sy - view.oy) / view.z];
const snap = v => Math.round(v);
function partAABB(p) { const b = DEFS[p.type].bbox; const pts = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]], ...DEFS[p.type].pins].map(([x, y]) => toWorld(p, x, y)); const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
function partAt(x, y) { for (let i = E.parts.length - 1; i >= 0; i--) { const p = E.parts[i], [lx, ly] = toLocal(p, x, y), b = DEFS[p.type].bbox; if (lx > b[0] - 0.15 && lx < b[2] + 0.15 && ly > b[1] - 0.15 && ly < b[3] + 0.15) return p; } return null; }
function pinAt(x, y, r = 0.45) {
  let best = null, bd = r * r;
  for (const p of E.parts) DEFS[p.type].pins.forEach((_, k) => { const [px, py] = Engine.pinPos(p, k), d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; best = { p, k, x: px, y: py }; } });
  for (const w of E.wires) for (const [px, py] of [[w.x1, w.y1], [w.x2, w.y2]]) { const d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; best = { w, x: px, y: py }; } }
  return best;
}
function segDist(x, y, w) { const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = dx * dx + dy * dy || 1, t = clamp(((x - w.x1) * dx + (y - w.y1) * dy) / L, 0, 1); return Math.hypot(x - w.x1 - t * dx, y - w.y1 - t * dy); }
function wireAt(x, y) { let best = null, bd = 0.35; for (const w of E.wires) { const d = segDist(x, y, w); if (d < bd) { bd = d; best = w; } } return best; }
const byId = id => E.parts.find(p => p.id === id) || E.wires.find(w => w.id === id);

// ---------- undo / save ----------
const undo = [], redo = [];
const ser = () => ({ parts: E.parts.map(p => ({ id: p.id, type: p.type, x: p.x, y: p.y, rot: p.rot, flip: !!p.flip, props: { ...p.props }, label: p.label })), wires: E.wires.filter(w => !w.broken).map(w => ({ id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })) });
function restore(s, keepState = true) {
  const old = new Map(E.parts.map(p => [p.id, p]));
  E.parts = s.parts.filter(q => DEFS[q.type]).map(q => { const o = old.get(q.id); const p = { ...q, props: { ...DEFS[q.type].props, ...q.props } }; if (keepState && o && o.type === q.type) { p.st = o.st; p.pinI = o.pinI; p.pinV = o.pinV; } return p; });
  E.wires = s.wires.map(w => ({ ...w }));
  E.dirtyNet = true;
  if (S.sel && !byId(S.sel)) S.sel = null;
}
function snapshot() { undo.push(JSON.stringify(ser())); if (undo.length > 120) undo.shift(); redo.length = 0; }
function changed() { E.dirtyNet = true; save(); inspDirty = true; }
let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem('aps-circuitlab-v1', JSON.stringify({ v: 1, ex: S.ex, ...ser() })); } catch (e) { } }, 300); }

// ---------- sound ----------
let AC = null;
function audio() { if (!S.sound) return null; try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) { return null; } return AC; }
function noise(dur, { f = 1800, q = 0.8, gain = 0.4, type = 'lowpass', attack = 0.002, f2 } = {}) {
  const a = audio(); if (!a) return; const n = Math.ceil(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1);
  const src = a.createBufferSource(); src.buffer = buf; const fl = a.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; if (f2) fl.frequency.exponentialRampToValueAtTime(f2, a.currentTime + dur);
  const g = a.createGain(), t = a.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(fl).connect(g).connect(a.destination); src.start();
}
function tone(f, dur, gain = 0.15, type = 'square', f2) { const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain(), t = a.currentTime; o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(a.destination); o.start(); o.stop(t + dur); }
const SND = {
  bang() { noise(0.6, { f: 900, gain: 0.9, f2: 120 }); tone(90, 0.25, 0.4, 'sine', 40); },
  pop() { noise(0.12, { f: 2500, gain: 0.5 }); },
  fizz() { noise(0.5, { f: 3500, type: 'bandpass', q: 1.5, gain: 0.25, attack: 0.03 }); },
  zap() { noise(0.09, { f: 5000, type: 'highpass', gain: 0.35 }); tone(1400, 0.06, 0.05, 'sawtooth', 300); },
  whoosh() { noise(1.2, { f: 500, gain: 0.5, attack: 0.15, f2: 2000 }); },
  click() { tone(2400, 0.018, 0.09, 'square'); },
  crack() { noise(0.05, { f: 6000, type: 'highpass', gain: 0.6 }); },
};
let lastZap = 0;

// ---------- effects ----------
const fx = [];
function burst(x, y, kind, n = 12, o = {}) {
  if (reduce) n = Math.ceil(n / 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, s = (o.speed || 6) * (0.3 + Math.random());
    const q = { kind, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (o.up || 0), life: 0, max: (o.life || 0.8) * (0.6 + Math.random() * 0.8) };
    if (kind === 'smoke') { q.vx *= 0.15; q.vy = -0.8 - Math.random(); q.r = 0.3 + Math.random() * 0.4; q.g = o.gray ?? (60 + Math.random() * 40); }
    if (kind === 'fire') { q.vx *= 0.15; q.vy = -2 - Math.random() * 2; q.r = 0.25 + Math.random() * 0.3; }
    if (kind === 'debris' || kind === 'confetti') { q.rot = Math.random() * TAU; q.vr = (Math.random() - 0.5) * 20; q.w = kind === 'confetti' ? 0.3 : 0.25 + Math.random() * 0.35; q.h = kind === 'confetti' ? 0.12 : 0.12 + Math.random() * 0.2; q.col = o.col || (kind === 'confetti' ? ['#efe6d2', '#d9cdb2', '#c8bfa8'][i % 3] : '#2b2f36'); }
    fx.push(q);
  }
}
function flash(x, y, r = 3, col = '255,240,210') { fx.push({ kind: 'flash', x, y, vx: 0, vy: 0, r, col, life: 0, max: 0.35 }); }
function stepFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const q = fx[i]; q.life += dt; if (q.life > q.max) { fx.splice(i, 1); continue; }
    if (q.kind === 'spark' || q.kind === 'debris' || q.kind === 'confetti') { q.vy += (q.kind === 'confetti' ? 4 : 18) * dt; if (q.kind === 'confetti') { q.vx *= 0.97; q.vy *= 0.96; } }
    if (q.kind === 'smoke') { q.r += dt * 0.9; q.vx += (Math.random() - 0.5) * dt * 2; }
    q.x += (q.vx || 0) * dt; q.y += (q.vy || 0) * dt; if (q.rot != null) q.rot += q.vr * dt;
  }
  if (fx.length > 1500) fx.splice(0, fx.length - 1500);
}
function drawFx(c) {
  for (const q of fx) {
    const k = q.life / q.max, [sx, sy] = W2S(q.x, q.y), z = view.z;
    if (q.kind === 'spark') { c.strokeStyle = `rgba(255,${Math.round(240 - 120 * k)},${Math.round(160 - 140 * k)},${1 - k})`; c.lineWidth = Math.max(1, z * 0.06); c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx - q.vx * z * 0.03, sy - q.vy * z * 0.03); c.stroke(); }
    else if (q.kind === 'smoke') { const r = q.r * z, a = 0.42 * (1 - k) * Math.min(1, q.life * 6); c.fillStyle = `rgba(${q.g},${q.g},${q.g + 6},${a})`; c.beginPath(); c.arc(sx, sy, r, 0, TAU); c.fill(); }
    else if (q.kind === 'fire') { const r = q.r * z * (1 - k * 0.6); c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = `rgba(255,${Math.round(200 - 150 * k)},40,${0.7 * (1 - k)})`; c.beginPath(); c.arc(sx, sy, r, 0, TAU); c.fill(); c.restore(); }
    else if (q.kind === 'debris' || q.kind === 'confetti') { c.save(); c.translate(sx, sy); c.rotate(q.rot); c.globalAlpha = 1 - k * k; c.fillStyle = q.col; c.fillRect(-q.w * z / 2, -q.h * z / 2, q.w * z, q.h * z); c.restore(); }
    else if (q.kind === 'flash') { const r = q.r * z * (0.4 + k); c.save(); c.globalCompositeOperation = 'lighter'; const g = c.createRadialGradient(sx, sy, 0, sx, sy, r); g.addColorStop(0, `rgba(${q.col},${0.9 * (1 - k)})`); g.addColorStop(1, `rgba(${q.col},0)`); c.fillStyle = g; c.beginPath(); c.arc(sx, sy, r, 0, TAU); c.fill(); c.restore(); }
  }
}
const SMOKE_T = { resistor: 230, pot: 220, led: 110, ecap: 90, capacitor: 200, inductor: 150, motor: 140, npn: 140, pnp: 140, nmos: 140, pmos: 140, relay: 120, battery: 75, diode: 160, zener: 160 };
function partCenter(p) { const b = partAABB(p); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
function emitters(dt) {
  if (reduce) return;
  const now = performance.now();
  for (const p of E.parts) {
    const st = p.st || {}, [cx, cy] = partCenter(p);
    const th = SMOKE_T[p.type] || (DEFS[p.type].gate ? 110 : 1e9);
    if (st.T > th && Math.random() < dt * 3 * clamp((st.T - th) / 60, 0.2, 4)) burst(cx, cy - 0.4, 'smoke', 1, { gray: 90 });
    if (st._failAt && now - st._failAt < 5000 && Math.random() < dt * 8 * (1 - (now - st._failAt) / 5000)) burst(cx, cy - 0.3, 'smoke', 1, { gray: 45 });
    if (st._fireAt && now - st._fireAt < 3500 && Math.random() < dt * 40) burst(cx + (Math.random() - 0.5), cy, 'fire', 1);
    if (st.arc && Math.random() < dt * 30) { const k = p.type === 'relay' ? 2 : 0, [ax, ay] = Engine.pinPos(p, k); burst((ax + cx) / 2, (ay + cy) / 2, 'spark', 2, { speed: 5, life: 0.25 }); if (now - lastZap > 120) { lastZap = now; SND.zap(); } }
  }
  for (const w of E.wires) if (w.T > 150 && !w.broken && Math.random() < dt * 4 * clamp((w.T - 150) / 200, 0.3, 4)) { const t = Math.random(); burst(w.x1 + (w.x2 - w.x1) * t, w.y1 + (w.y2 - w.y1) * t, 'smoke', 1, { gray: 110 }); }
}

// ---------- events ----------
const recent = new Map();
function onEvent(ev) {
  const p = ev.p, now = performance.now();
  const at = p ? partCenter(p) : (() => { const ws = E.wires.filter(w => w.T > 150); const w = ws[0] || E.wires[0]; return w ? [(w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2] : [0, 0]; })();
  const [x, y] = at;
  if (!isFinite(x) || !isFinite(y)) { console.warn('event at', at, ev.kind, p && p.label); }
  if (p && ['explode', 'blow', 'burn', 'fire', 'vent', 'crack', 'pop'].includes(ev.kind)) { p.st._failAt = now; if (ev.kind === 'fire') p.st._fireAt = now; }
  switch (ev.kind) {
    case 'explode': SND.bang(); flash(x, y, 4); burst(x, y, 'spark', 26, { speed: 9 }); burst(x, y, 'debris', 10, { speed: 8, up: 4, life: 1.4, col: p && p.type === 'ecap' ? '#243f99' : '#2b2f36' }); if (p && p.type === 'ecap') burst(x, y, 'confetti', 26, { speed: 7, up: 3, life: 2.5 }); burst(x, y, 'smoke', 14, { gray: 70 }); S.shake = 0.45; break;
    case 'blow': SND.pop(); flash(x, y, 2.2); burst(x, y, 'spark', 14, { speed: 6 }); burst(x, y, 'smoke', 4); break;
    case 'burn': SND.fizz(); burst(x, y, 'smoke', 10, { gray: 55 }); burst(x, y, 'spark', 6, { speed: 4 }); break;
    case 'fire': SND.whoosh(); flash(x, y, 3, '255,150,60'); burst(x, y, 'fire', 20); burst(x, y, 'smoke', 12, { gray: 40 }); S.shake = 0.2; break;
    case 'vent': SND.fizz(); burst(x, y, 'smoke', 18, { gray: 150 }); break;
    case 'crack': SND.crack(); burst(x, y, 'spark', 10, { speed: 5 }); flash(x, y, 1.5); break;
    case 'pop': SND.pop(); flash(x, y - 1.5, 2.5); break;
    case 'arc': break;
    case 'wire': SND.pop(); for (const w of E.wires.filter(w => w.broken && !w._fx)) { w._fx = true; const mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2; flash(mx, my, 2, '255,170,90'); burst(mx, my, 'spark', 16, { speed: 7 }); burst(mx, my, 'smoke', 6); } break;
    case 'click': SND.click(); break;
  }
  if (ev.kind === 'click' || !ev.msg) return;
  const key = ev.kind + (p ? p.id : 'w'), last = recent.get(key) || 0;
  if (now - last < (ev.kind === 'arc' || ev.kind === 'smoke' ? 4000 : 600)) return;
  recent.set(key, now);
  const lvl = ['explode', 'blow', 'burn', 'fire', 'crack', 'wire'].includes(ev.kind) ? 'crit' : 'warn';
  log(ev.msg, lvl, ev.t);
  toast(ev.msg, lvl);
  if (lvl === 'crit') { $('alarm').textContent = ev.msg.replace(/<[^>]+>/g, '').split(/(?<=[.!:—]) /)[0]; $('alarm').className = 'alarm crit'; alarmT = now; }
  inspDirty = true;
}
let alarmT = 0;
function log(msg, cls = '', t = E.t) { const li = document.createElement('li'); li.className = cls; li.innerHTML = `<time>${fmtT(t)}</time><i class="d"></i><span>${msg}</span>`; const ul = $('log'); ul.prepend(li); while (ul.children.length > 80) ul.lastChild.remove(); }
let toastT = 0;
function toast(msg, cls = '') { const el = $('toast'); el.innerHTML = msg; el.className = 'toast show ' + cls; clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), cls === 'crit' ? 7000 : 4500); }
const fmtT = t => t < 10 ? t.toFixed(3) + ' s' : t < 600 ? t.toFixed(1) + ' s' : (t / 60).toFixed(1) + ' min';

// ---------- scope ----------
const TRC = ['#ffc857', '#4fb6ff', '#ff4f9a', '#5be39a'];
let traces = [];
function scopeOpts(p) {
  const t = p.type, n = DEFS[t].pins.length;
  if (t === 'npn' || t === 'pnp') return [['vce', 'V_CE', 'V'], ['ic', 'I_C', 'A'], ['ib', 'I_B', 'A']];
  if (t === 'nmos' || t === 'pmos') return [['vds', 'V_DS', 'V'], ['id', 'I_D', 'A'], ['vgs', 'V_GS', 'V']];
  if (t === 'motor') return [['v', 'V', 'V'], ['i', 'I', 'A'], ['w', 'speed', 'rpm']];
  if (t === 'lamp') return [['v', 'V', 'V'], ['i', 'I', 'A'], ['tk', 'filament', 'K']];
  if (t === 'dff') return [['q', 'Q', 'V'], ['clk', 'CLK', 'V']];
  if (DEFS[t].gate) return [['out', 'out', 'V']];
  if (t === 'ground' || t === 'hexdisp') return [];
  if (n === 1) return [['v1', 'V', 'V']];
  if (t === 'relay') return [['i', 'coil I', 'A'], ['il', 'load I', 'A']];
  if (t === 'pot') return [['vw', 'wiper V', 'V'], ['i', 'I', 'A']];
  return [['v', 'V', 'V'], ['i', 'I', 'A']].concat(SMOKE_T[t] ? [['T', 'temp', '°C']] : []);
}
function qv(p, q) {
  const V = p.pinV, I = p.pinI;
  switch (q) {
    case 'v': return V[0] - V[1]; case 'i': return p.type === 'motor' ? p.st.i : I[0]; case 'v1': return V[0];
    case 'vce': case 'vds': return V[1] - V[2]; case 'ic': case 'id': return I[1]; case 'ib': return I[0]; case 'vgs': return V[0] - V[2];
    case 'w': return (p.st.w || 0) * 30 / Math.PI; case 'tk': return p.st.Tk; case 'T': return p.st.T;
    case 'out': return V[V.length - 1]; case 'q': return V[2]; case 'clk': return V[1]; case 'il': return I[2]; case 'vw': return V[2];
  }
  return 0;
}
function addTrace(pid, q) {
  if (traces.some(t => t.pid === pid && t.q === q)) return;
  if (traces.length >= 4) traces.shift();
  const p = byId(pid); if (!p) return;
  const o = scopeOpts(p).find(o => o[0] === q) || [q, q, ''];
  const used = new Set(traces.map(t => t.col));
  traces.push({ pid, q, name: `${p.label} ${o[1]}`, unit: o[2], col: TRC.find(c => !used.has(c)) || TRC[0], t: new Float64Array(3000), v: new Float32Array(3000), n: 0, h: 0, last: -1 });
  renderTraceList();
}
function renderTraceList() {
  $('trlist').innerHTML = traces.map((t, i) => `<button data-i="${i}" title="Remove trace"><i style="background:${t.col}"></i>${t.name} ✕</button>`).join('') || '<span class="note" style="margin:0">Select a part and press a “Scope” button to plot it here.</span>';
}
$('trlist').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; traces.splice(+b.dataset.i, 1); renderTraceList(); });
function recordScope() {
  for (const tr of traces) {
    if (E.t - tr.last < S.win / 700) continue;
    const p = byId(tr.pid); if (!p || !p.pinV) continue;
    tr.last = E.t; tr.t[tr.h] = E.t; tr.v[tr.h] = qv(p, tr.q); tr.h = (tr.h + 1) % tr.t.length; tr.n = Math.min(tr.n + 1, tr.t.length);
  }
}
function drawScope() {
  const cv = $('scope'), c = cv.getContext('2d'), r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
  c.setTransform(d, 0, 0, d, 0, 0); const W = r.width, H = r.height; c.clearRect(0, 0, W, H);
  c.fillStyle = '#0a0d10'; c.fillRect(0, 0, W, H);
  const L = 8, R = W - 8, T = 8, B = H - 22;
  c.strokeStyle = '#1a2027'; c.lineWidth = 1;
  for (let i = 0; i <= 10; i++) { const x = L + (R - L) * i / 10; c.beginPath(); c.moveTo(x, T); c.lineTo(x, B); c.stroke(); }
  for (let i = 0; i <= 8; i++) { const y = T + (B - T) * i / 8; c.beginPath(); c.moveTo(L, y); c.lineTo(R, y); c.stroke(); }
  c.strokeStyle = '#2a333d'; c.beginPath(); c.moveTo(L, (T + B) / 2); c.lineTo(R, (T + B) / 2); c.stroke();
  const t1 = E.t, t0 = t1 - S.win;
  c.fillStyle = '#5d6873'; c.font = '500 11px JetBrains Mono, monospace'; c.textAlign = 'left'; c.fillText(`${eng(S.win / 10, 's')}/div`, L, H - 6); c.textAlign = 'right'; c.fillText(`t = ${fmtT(t1)}`, R, H - 6);
  traces.forEach((tr, ti) => {
    let mn = Infinity, mx = -Infinity; const N = tr.t.length;
    for (let j = 0; j < tr.n; j++) { const k = (tr.h - 1 - j + N) % N; if (tr.t[k] < t0) break; const v = tr.v[k]; if (v < mn) mn = v; if (v > mx) mx = v; }
    if (!isFinite(mn)) return;
    if (mx - mn < 1e-9) { const m = Math.max(Math.abs(mx) * 0.1, 1e-6); mn -= m; mx += m; }
    let span = mx - mn; mn -= span * 0.08; mx += span * 0.08; if (mn > 0 && mn < span * 0.5) mn = 0; if (mx < 0 && -mx < span * 0.5) mx = 0;
    const Y = v => B - (v - mn) / (mx - mn) * (B - T);
    c.strokeStyle = tr.col; c.lineWidth = 1.6; c.beginPath(); let first = true;
    for (let j = tr.n - 1; j >= 0; j--) { const k = (tr.h - 1 - j + N) % N; if (tr.t[k] < t0) continue; const x = L + (tr.t[k] - t0) / S.win * (R - L), y = Y(tr.v[k]); first ? c.moveTo(x, y) : c.lineTo(x, y); first = false; }
    c.stroke();
    if (mn < 0 && mx > 0) { c.setLineDash([2, 4]); c.strokeStyle = tr.col + '55'; c.beginPath(); c.moveTo(L, Y(0)); c.lineTo(R, Y(0)); c.stroke(); c.setLineDash([]); }
    const last = tr.v[(tr.h - 1 + N) % N];
    c.textAlign = 'left'; c.fillStyle = tr.col; c.font = '500 12px JetBrains Mono, monospace';
    c.fillText(`${tr.name}  ${eng(last, tr.unit === '°C' || tr.unit === 'K' || tr.unit === 'rpm' ? '' : tr.unit)}${tr.unit === '°C' || tr.unit === 'K' || tr.unit === 'rpm' ? ' ' + tr.unit : ''}`, L + 6, T + 16 + ti * 17);
    c.fillStyle = tr.col + 'aa'; c.textAlign = 'right'; c.font = '500 11px JetBrains Mono, monospace'; c.fillText(`${eng(mx, tr.unit.length <= 1 ? tr.unit : '', 3)} … ${eng(mn, tr.unit.length <= 1 ? tr.unit : '', 3)}`, R - 6, T + 16 + ti * 17);
  });
  if (!traces.length) { c.fillStyle = '#5d6873'; c.textAlign = 'center'; c.font = '13px Inter, sans-serif'; c.fillText('No traces — select a part and press “Scope”.', W / 2, H / 2); }
}

// ---------- board rendering ----------
const board = $('board'), bc = board.getContext('2d');
let BW = 0, BH = 0, vmaxS = 5;
function sizeBoard() { const r = board.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); BW = r.width; BH = r.height; board.width = Math.round(BW * d); board.height = Math.round(BH * d); }
new ResizeObserver(sizeBoard).observe(board);
function vcol(v, a = 1) {
  if (!S.colors || v == null) return `rgba(120,132,145,${a})`;
  const t = clamp(v / vmaxS, -1, 1), s = Math.sqrt(Math.abs(t));
  const base = [96, 108, 120], to = t >= 0 ? [255, 200, 87] : [79, 182, 255];
  return `rgba(${Math.round(base[0] + (to[0] - base[0]) * s)},${Math.round(base[1] + (to[1] - base[1]) * s)},${Math.round(base[2] + (to[2] - base[2]) * s)},${a})`;
}
const dotSpeed = I => { const a = Math.abs(I); return a < 2e-6 ? 0 : Math.sign(I) * Math.min(9, 1.2 * Math.log10(a / 1e-6 + 1)); };
function dotsAlong(c, x1, y1, x2, y2, ph) {
  const L = Math.hypot(x2 - x1, y2 - y1); if (L < 0.05) return;
  const sp = 1; let s = ((ph % sp) + sp) % sp;
  for (; s < L; s += sp) { const t = s / L, [sx, sy] = W2S(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); c.moveTo(sx + view.z * 0.09, sy); c.arc(sx, sy, view.z * 0.09, 0, TAU); }
}
function render(dtReal) {
  if (E.dirtyNet) E.build();
  const d = Math.min(2, devicePixelRatio || 1), c = bc;
  c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, BW, BH);
  let shx = 0, shy = 0; if (S.shake > 0) { shx = (Math.random() - 0.5) * 14 * S.shake; shy = (Math.random() - 0.5) * 14 * S.shake; S.shake = Math.max(0, S.shake - dtReal * 1.6); }
  c.translate(shx, shy);
  const z = view.z;
  // grid
  const [gx0, gy0] = S2W(0, 0), [gx1, gy1] = S2W(BW, BH);
  if (z >= 9) { c.fillStyle = 'rgba(120,135,150,.22)'; for (let x = Math.floor(gx0); x <= gx1; x++) for (let y = Math.floor(gy0); y <= gy1; y++) { const [sx, sy] = W2S(x, y); c.fillRect(sx - 0.75, sy - 0.75, 1.5, 1.5); } }
  c.strokeStyle = 'rgba(120,135,150,.06)'; c.lineWidth = 1; c.beginPath();
  for (let x = Math.ceil(gx0 / 5) * 5; x <= gx1; x += 5) { const [sx] = W2S(x, 0); c.moveTo(sx, 0); c.lineTo(sx, BH); }
  for (let y = Math.ceil(gy0 / 5) * 5; y <= gy1; y += 5) { const [, sy] = W2S(0, y); c.moveTo(0, sy); c.lineTo(BW, sy); }
  c.stroke();
  // voltage scale
  let vm = 1; if (E.x) for (const v of E.x) vm = Math.max(vm, Math.abs(v)); vmaxS += (vm - vmaxS) * Math.min(1, dtReal * 3);
  // wires
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const w of E.wires) {
    const [a, b] = [W2S(w.x1, w.y1), W2S(w.x2, w.y2)];
    if (w.broken) { c.strokeStyle = 'rgba(120,50,30,.8)'; c.lineWidth = z * 0.12; c.setLineDash([z * 0.25, z * 0.35]); c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); c.setLineDash([]); continue; }
    const v = E.keyV(w.x1, w.y1), sel = S.sel === w.id;
    if (sel) { c.strokeStyle = 'rgba(179,140,255,.45)'; c.lineWidth = z * 0.42; c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); }
    c.strokeStyle = vcol(v); c.lineWidth = z * 0.16; c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke();
    if (w.T > 60) { const k = clamp((w.T - 60) / 700, 0, 1); c.save(); c.shadowColor = '#ff5a1f'; c.shadowBlur = 18 * k; c.strokeStyle = `rgba(255,${Math.round(150 - 100 * k)},40,${0.25 + 0.7 * k})`; c.lineWidth = z * (0.16 + 0.1 * k); c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); c.restore(); }
  }
  // leads
  for (const p of E.parts) {
    const le = LEADS[p.type]; if (!le) continue;
    DEFS[p.type].pins.forEach((pin, k) => { const [x1, y1] = Engine.pinPos(p, k), [x2, y2] = toWorld(p, le[k][0], le[k][1]); c.strokeStyle = vcol(p.pinV ? p.pinV[k] : 0); c.lineWidth = z * 0.11; c.beginPath(); c.moveTo(...W2S(x1, y1)); c.lineTo(...W2S(x2, y2)); c.stroke(); });
  }
  // junctions
  if (E.XY) for (let i = 0; i < E.XY.length; i++) if (E.deg[i] >= 3) { const [x, y] = E.XY[i], [sx, sy] = W2S(x, y); c.fillStyle = vcol(E.pointV(i)); c.beginPath(); c.arc(sx, sy, z * 0.2, 0, TAU); c.fill(); }
  // bodies
  for (const p of E.parts) {
    const [sx, sy] = W2S(p.x, p.y), sel = S.sel === p.id, hov = S.hover && S.hover.p === p && !S.hover.pin;
    c.save(); c.translate(sx, sy); c.scale(z, z); c.rotate((p.rot & 3) * Math.PI / 2); if (p.flip) c.scale(-1, 1);
    if (sel || hov) { const b = DEFS[p.type].bbox; c.strokeStyle = sel ? 'rgba(179,140,255,.9)' : 'rgba(232,236,239,.25)'; c.lineWidth = 0.07; c.setLineDash([0.25, 0.18]); CLD.rr(c, b[0] - 0.25, b[1] - 0.25, b[2] - b[0] + 0.5, b[3] - b[1] + 0.5, 0.3); c.stroke(); c.setLineDash([]); }
    try { D[p.type](c, p, { rot: p.rot & 3, flip: !!p.flip }); } catch (e) { console.error(e); }
    c.restore();
  }
  // pins
  for (const p of E.parts) p._pp && p._pp.forEach((pi, k) => {
    const [x, y] = E.XY[pi], [sx, sy] = W2S(x, y), open = E.deg[pi] < 2;
    if (open) { c.strokeStyle = 'rgba(255,107,90,.75)'; c.lineWidth = 1.5; c.beginPath(); c.arc(sx, sy, z * 0.17, 0, TAU); c.stroke(); }
    else if (z > 14) { c.fillStyle = vcol(p.pinV[k]); c.beginPath(); c.arc(sx, sy, z * 0.09, 0, TAU); c.fill(); }
  });
  if (S.hover && S.hover.pin) { const [sx, sy] = W2S(S.hover.x, S.hover.y); c.strokeStyle = '#b38cff'; c.lineWidth = 2; c.beginPath(); c.arc(sx, sy, z * 0.3, 0, TAU); c.stroke(); }
  // current dots
  if (S.dots && E.nets) {
    const adv = S.paused ? 0 : dtReal;
    c.fillStyle = 'rgba(255,236,190,.92)'; c.beginPath();
    for (const net of E.nets) for (const s of net.segs) { const v = dotSpeed(s.I); if (!v) continue; s.ph = (s.ph || 0) + v * adv; const [x1, y1] = E.XY[s.a], [x2, y2] = E.XY[s.b]; dotsAlong(c, x1, y1, x2, y2, s.ph); }
    for (const p of E.parts) { const le = LEADS[p.type]; if (!le || !p.pinI) continue; p._ph = p._ph || []; DEFS[p.type].pins.forEach((_, k) => { const v = dotSpeed(p.pinI[k]); if (!v) return; p._ph[k] = (p._ph[k] || 0) + v * adv; const [x1, y1] = Engine.pinPos(p, k), [x2, y2] = toWorld(p, le[k][0], le[k][1]); dotsAlong(c, x1, y1, x2, y2, p._ph[k]); }); }
    c.fill();
  }
  // labels
  if (S.labels && z > 11) {
    c.font = '500 11.5px JetBrains Mono, monospace'; c.textAlign = 'center'; c.textBaseline = 'bottom';
    for (const p of E.parts) {
      if (DEFS[p.type].noLabel) continue;
      const b = partAABB(p), [sx, sy] = W2S((b[0] + b[2]) / 2, b[1]), v = valueText(p), st = p.st || {};
      const s = p.label + (v ? ' · ' + v : ''), bad = st.broken ? ' ✕ ' + (st.broken === true ? 'broken' : st.broken) : st.rotorGone ? ' ✕ rotor' : '';
      c.fillStyle = 'rgba(11,13,16,.7)'; const w = c.measureText(s + bad).width; c.fillRect(sx - w / 2 - 4, sy - 19, w + 8, 16);
      c.fillStyle = bad ? '#ffb0b0' : S.sel === p.id ? '#e8ecef' : '#8b97a3'; c.fillText(s + bad, sx, sy - 4);
    }
  }
  // ghost / wire preview
  if (S.placing && S.mouse) {
    const [wx, wy] = S2W(S.mouse[0], S.mouse[1]), g = ghostPart(snap(wx), snap(wy));
    const [sx, sy] = W2S(g.x, g.y); c.save(); c.globalAlpha = 0.6; c.translate(sx, sy); c.scale(z, z); c.rotate(g.rot * Math.PI / 2);
    const le = LEADS[g.type]; c.strokeStyle = '#8b97a3'; c.lineWidth = 0.11; DEFS[g.type].pins.forEach((pin, k) => { c.beginPath(); c.moveTo(pin[0], pin[1]); c.lineTo(le[k][0], le[k][1]); c.stroke(); });
    try { D[g.type](c, g, { rot: g.rot, flip: false }); } catch (e) { } c.restore();
  }
  const wp = wirePreview();
  if (wp) { c.strokeStyle = 'rgba(179,140,255,.9)'; c.lineWidth = z * 0.16; c.setLineDash([z * 0.3, z * 0.2]); c.beginPath(); wp.forEach(([x1, y1, x2, y2]) => { c.moveTo(...W2S(x1, y1)); c.lineTo(...W2S(x2, y2)); }); c.stroke(); c.setLineDash([]); const [ex, ey] = W2S(wp[wp.length - 1][2], wp[wp.length - 1][3]); c.fillStyle = '#b38cff'; c.beginPath(); c.arc(ex, ey, z * 0.18, 0, TAU); c.fill(); }
  drawFx(c);
}
function ghostPart(x, y) {
  const pl = S.placing, g = { type: pl.type, x, y, rot: S.ghostRot, flip: false, props: { ...DEFS[pl.type].props, ...pl.props }, st: { T: 25 }, pinV: DEFS[pl.type].pins.map(() => 0), pinI: DEFS[pl.type].pins.map(() => 0) };
  if (DEFS[pl.type].init) DEFS[pl.type].init(g); return g;
}
function route(x0, y0, x1, y1, axis) { if (x0 === x1 || y0 === y1) return [[x0, y0, x1, y1]]; return axis === 'v' ? [[x0, y0, x0, y1], [x0, y1, x1, y1]] : [[x0, y0, x1, y0], [x1, y0, x1, y1]]; }
function wirePreview() {
  const d = S.drag;
  if (d && d.mode === 'wire' && d.moved) return route(d.x0, d.y0, d.x1, d.y1, d.axis);
  if (S.chain && S.mouse) { const [wx, wy] = S2W(...S.mouse), x1 = snap(wx), y1 = snap(wy); if (x1 !== S.chain.x || y1 !== S.chain.y) return route(S.chain.x, S.chain.y, x1, y1, Math.abs(x1 - S.chain.x) >= Math.abs(y1 - S.chain.y) ? 'h' : 'v'); }
  return null;
}

// ---------- editing ----------
function attached(p) { // wire endpoints sitting on this part's pins
  const out = []; DEFS[p.type].pins.forEach((_, k) => { const [x, y] = Engine.pinPos(p, k); for (const w of E.wires) { if (w.x1 === x && w.y1 === y) out.push([w, 1, k]); if (w.x2 === x && w.y2 === y) out.push([w, 2, k]); } }); return out;
}
function reattach(p, list) { for (const [w, end, k] of list) { const [x, y] = Engine.pinPos(p, k); if (end === 1) { w.x1 = x; w.y1 = y; } else { w.x2 = x; w.y2 = y; } } E.wires = E.wires.filter(w => w.x1 !== w.x2 || w.y1 !== w.y2); }
function addWires(segs) { for (const [x1, y1, x2, y2] of segs) if (x1 !== x2 || y1 !== y2) { if (E.wires.some(w => (w.x1 === x1 && w.y1 === y1 && w.x2 === x2 && w.y2 === y2) || (w.x1 === x2 && w.y1 === y2 && w.x2 === x1 && w.y2 === y1))) continue; E.wires.push({ id: newId('w'), x1, y1, x2, y2 }); } }
function placePart(pl, x, y, rot) {
  snapshot();
  const p = { id: newId('p'), type: pl.type, x, y, rot, flip: false, props: { ...DEFS[pl.type].props, ...pl.props } };
  E.parts.push(p); autoLabel(E.parts); S.sel = p.id; changed();
  return p;
}
function deleteSel(target) {
  const t = target || (S.sel && byId(S.sel)); if (!t) return;
  snapshot();
  if (t.type) E.parts = E.parts.filter(p => p !== t); else E.wires = E.wires.filter(w => w !== t);
  traces = traces.filter(tr => tr.pid !== t.id); renderTraceList();
  if (S.sel === t.id) S.sel = null; changed();
}
function rotateSel(dir = 1) {
  if (S.placing) { S.ghostRot = (S.ghostRot + dir + 4) & 3; return; }
  const p = S.sel && byId(S.sel); if (!p || !p.type) return;
  snapshot(); const at = attached(p); p.rot = (p.rot + dir + 4) & 3; reattach(p, at); changed();
}
function flipSel() { const p = S.sel && byId(S.sel); if (!p || !p.type) return; snapshot(); const at = attached(p); p.flip = !p.flip; reattach(p, at); changed(); }
function dupSel() { const p = S.sel && byId(S.sel); if (!p || !p.type) return; const q = placePart({ type: p.type, props: { ...p.props } }, p.x + 2, p.y + 2, p.rot); q.flip = p.flip; }
function repair(p) { E.repair(p); p._ph = null; E.be = 2; inspDirty = true; log(`${p.label} replaced with a new part.`, 'good'); }
function repairAll() {
  let n = 0; for (const p of E.parts) if (p.st && (p.st.broken || p.st.rotorGone || p.st.T > 60)) { E.repair(p); n++; }
  let w = 0; for (const x of E.wires) if (x.broken || x.T > 30) { if (x.broken) w++; x.broken = false; x.T = 25; x.smoked = false; x._fx = false; }
  if (w) E.dirtyNet = true; E.be = 2; inspDirty = true;
  log(n || w ? `Repaired ${n} part${n === 1 ? '' : 's'}${w ? ` and ${w} wire${w === 1 ? '' : 's'}` : ''}.` : 'Nothing to repair.', 'good');
  $('alarm').textContent = ''; save();
}

// ---------- pointer input ----------
const ptrs = new Map();
function evW(e) { const r = board.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
function updateHover(sx, sy) {
  const [wx, wy] = S2W(sx, sy), pin = pinAt(wx, wy);
  if (pin) S.hover = { pin: true, p: pin.p, k: pin.k, w: pin.w, x: pin.x, y: pin.y };
  else { const p = partAt(wx, wy); if (p) S.hover = { p }; else { const w = wireAt(wx, wy); S.hover = w ? { w } : null; } }
  board.style.cursor = S.placing ? 'copy' : S.tool === 'delete' ? (S.hover && !S.hover.pin ? 'not-allowed' : 'default') : S.tool === 'wire' || (S.hover && S.hover.pin) ? 'crosshair' : S.hover && S.hover.p && DEFS[S.hover.p.type].interact ? 'pointer' : S.hover && S.hover.p ? 'move' : 'default';
}
board.addEventListener('pointerdown', e => {
  audio();
  board.focus({ preventScroll: true });
  const [sx, sy] = evW(e); ptrs.set(e.pointerId, [sx, sy]); board.setPointerCapture(e.pointerId);
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; S.drag = { mode: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]), z0: view.z, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, ox: view.ox, oy: view.oy }; return; }
  if (e.button === 2) { if (S.placing) { S.placing = null; markTiles(); } S.chain = null; return; }
  S.mouse = [sx, sy];
  const [wx, wy] = S2W(sx, sy), gx = snap(wx), gy = snap(wy);
  if (S.placing) { placePart(S.placing, gx, gy, S.ghostRot); if (!e.shiftKey) { S.placing = null; markTiles(); } return; }
  if (S.chain) { const ax = Math.abs(gx - S.chain.x) >= Math.abs(gy - S.chain.y) ? 'h' : 'v'; if (gx !== S.chain.x || gy !== S.chain.y) { snapshot(); addWires(route(S.chain.x, S.chain.y, gx, gy, ax)); changed(); } const hit = pinAt(wx, wy); S.chain = hit || (gx === S.chain.x && gy === S.chain.y) ? null : { x: gx, y: gy }; return; }
  const pin = pinAt(wx, wy);
  if (S.tool === 'delete') { const t = (pin && pin.w) || partAt(wx, wy) || wireAt(wx, wy); if (t) deleteSel(t); return; }
  if (pin || S.tool === 'wire') { const x0 = pin ? pin.x : gx, y0 = pin ? pin.y : gy; S.drag = { mode: 'wire', x0, y0, x1: x0, y1: y0, moved: false, axis: null, sx, sy }; return; }
  const p = partAt(wx, wy);
  if (p) {
    S.sel = p.id; inspDirty = true;
    if (DEFS[p.type].interact === 'momentary') { p.props.on = true; E.be = 2; SND.click(); S.drag = { mode: 'press', p }; return; }
    S.drag = { mode: 'move', p, gx: wx - p.x, gy: wy - p.y, x0: p.x, y0: p.y, moved: false, sx, sy, at: attached(p) };
    return;
  }
  const w = wireAt(wx, wy);
  if (w) { S.sel = w.id; inspDirty = true; return; }
  S.drag = { mode: 'pan', sx, sy, ox: view.ox, oy: view.oy, moved: false };
});
board.addEventListener('pointermove', e => {
  const [sx, sy] = evW(e); S.mouse = [sx, sy];
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, [sx, sy]);
  const d = S.drag;
  if (!d) { updateHover(sx, sy); hudFor(); return; }
  if (d.mode === 'pinch' && ptrs.size === 2) { const [a, b] = [...ptrs.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]), z = clamp(d.z0 * dist / d.d0, 6, 90); view.ox = d.cx - (d.cx - d.ox) * z / d.z0; view.oy = d.cy - (d.cy - d.oy) * z / d.z0; view.z = z; return; }
  const [wx, wy] = S2W(sx, sy);
  if (d.mode === 'pan') { if (Math.hypot(sx - d.sx, sy - d.sy) > 3) d.moved = true; view.ox = d.ox + sx - d.sx; view.oy = d.oy + sy - d.sy; }
  else if (d.mode === 'wire') { d.x1 = snap(wx); d.y1 = snap(wy); if (!d.axis && Math.hypot(sx - d.sx, sy - d.sy) > view.z * 0.4) { d.axis = Math.abs(sx - d.sx) >= Math.abs(sy - d.sy) ? 'h' : 'v'; } if (d.x1 !== d.x0 || d.y1 !== d.y0) d.moved = true; updateHover(sx, sy); }
  else if (d.mode === 'move') {
    if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) > 4) { d.moved = true; snapshot(); }
    if (d.moved) { const nx = snap(wx - d.gx), ny = snap(wy - d.gy); if (nx !== d.p.x || ny !== d.p.y) { d.p.x = nx; d.p.y = ny; for (const [w, end, k] of d.at) { const [x, y] = Engine.pinPos(d.p, k); if (end === 1) { w.x1 = x; w.y1 = y; } else { w.x2 = x; w.y2 = y; } } E.dirtyNet = true; } }
  }
});
function endPtr(e) {
  ptrs.delete(e.pointerId);
  const d = S.drag; if (!d) return;
  if (d.mode === 'pinch') { if (ptrs.size < 2) S.drag = null; return; }
  S.drag = null;
  if (d.mode === 'wire') {
    if (d.moved) { snapshot(); addWires(route(d.x0, d.y0, d.x1, d.y1, d.axis || 'h')); changed(); }
    else S.chain = { x: d.x0, y: d.y0 };
  } else if (d.mode === 'move') {
    if (d.moved) { E.wires = E.wires.filter(w => w.x1 !== w.x2 || w.y1 !== w.y2); changed(); }
    else if (DEFS[d.p.type].interact === 'toggle') { d.p.props.on = !d.p.props.on; E.be = 2; SND.click(); save(); inspDirty = true; }
  } else if (d.mode === 'press') { d.p.props.on = false; E.be = 2; }
  else if (d.mode === 'pan' && !d.moved) { S.sel = null; inspDirty = true; }
}
board.addEventListener('pointerup', endPtr);
board.addEventListener('pointercancel', endPtr);
board.addEventListener('pointerleave', () => { if (!S.drag) { S.hover = null; $('hud').textContent = ''; } });
board.addEventListener('contextmenu', e => e.preventDefault());
board.addEventListener('wheel', e => {
  e.preventDefault();
  const [sx, sy] = evW(e), [wx, wy] = S2W(sx, sy), p = partAt(wx, wy);
  if (p && p.type === 'pot') { p.props.pos = clamp(+(p.props.pos - Math.sign(e.deltaY) * 0.02).toFixed(3), 0, 1); inspDirty = true; save(); return; }
  const z = clamp(view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), 6, 90);
  view.ox = sx - (sx - view.ox) * z / view.z; view.oy = sy - (sy - view.oy) * z / view.z; view.z = z;
}, { passive: false });

function hudFor() {
  const h = S.hover, el = $('hud');
  if (!h) { el.textContent = S.placing ? `Placing ${S.placing.name} — click to drop · R rotates · Esc cancels` : S.chain ? 'Wiring — click to add a corner, click a pin to finish · Esc stops' : ''; return; }
  if (h.pin && h.p && h.p.pinV) { const p = h.p; el.textContent = `${p.label} · ${DEFS[p.type].pinNames[h.k]} · ${eng(p.pinV[h.k], 'V')} · ${eng(p.pinI[h.k], 'A')} into the pin`; return; }
  if (h.w) { const w = h.w, v = E.keyV(w.x1, w.y1); el.textContent = `wire · node ${v == null ? '—' : eng(v, 'V')} · ${eng(w._I || 0, 'A')}${w.T > 40 ? ` · ${w.T.toFixed(0)} °C` : ''}`; return; }
  if (h.p) { const p = h.p, info = DEFS[p.type].info ? DEFS[p.type].info(p).slice(0, 3).map(r => r[1]).join(' · ') : ''; el.textContent = `${p.label} ${DEFS[p.type].name.toLowerCase()}${info ? ' · ' + info : ''}`; }
}

// ---------- keyboard ----------
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,select,textarea')) return;
  const k = e.key, mod = e.ctrlKey || e.metaKey;
  if (mod && (k === 'z' || k === 'Z')) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
  if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); doRedo(); return; }
  if (mod && (k === 'd' || k === 'D')) { e.preventDefault(); dupSel(); return; }
  if (mod) return;
  if (k === ' ') { e.preventDefault(); setPause(!S.paused); }
  else if (k === 'r' || k === 'R') rotateSel(e.shiftKey ? -1 : 1);
  else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSel(); }
  else if (k === 'Escape') { S.placing = null; S.chain = null; S.drag = null; markTiles(); setTool('select'); }
  else if (k === 'w' || k === 'W') setTool(S.tool === 'wire' ? 'select' : 'wire');
  else if (k === 'v' || k === 'V') setTool('select');
  else if (k === 'x' || k === 'X') setTool('delete');
  else if (k === 'f' || k === 'F') fit();
  else if (k === 'm' || k === 'M') flipSel();
  else if (k >= '1' && k <= '4') setSpeed([0.01, 0.1, 1, 10][+k - 1]);
});
function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(ser())); restore(JSON.parse(undo.pop())); changed(); }
function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(ser())); restore(JSON.parse(redo.pop())); changed(); }

// ---------- toolbar / header ----------
function setTool(t) { S.tool = t; S.chain = null; document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t)); }
document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('undo').onclick = doUndo; $('redo').onclick = doRedo; $('rotate').onclick = () => rotateSel(1); $('fit').onclick = () => fit();
for (const [id, key] of [['vColors', 'colors'], ['vDots', 'dots'], ['vLabels', 'labels']]) $(id).onclick = () => { S[key] = !S[key]; $(id).setAttribute('aria-pressed', S[key]); };
function setPause(v) { S.paused = v; $('pause').setAttribute('aria-pressed', v); $('pause').textContent = v ? 'Run' : 'Pause'; $('pause').classList.toggle('on', v); }
$('pause').onclick = () => setPause(!S.paused);
function setSpeed(s) { S.speed = s; document.querySelectorAll('#speed button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.s === s)); }
document.querySelectorAll('#speed button').forEach(b => b.onclick = () => setSpeed(+b.dataset.s));
function setWin(w) { S.win = w; document.querySelectorAll('#win button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.w === w)); }
document.querySelectorAll('#win button').forEach(b => b.onclick = () => setWin(+b.dataset.w));
$('repairAll').onclick = repairAll;
$('sound').onclick = () => { S.sound = !S.sound; $('sound').setAttribute('aria-pressed', S.sound); $('sound').textContent = S.sound ? 'Sound on' : 'Sound off'; };
$('clearB').onclick = () => { snapshot(); E.parts = []; E.wires = []; S.sel = null; traces = []; renderTraceList(); changed(); toast('Bench cleared — Ctrl+Z brings it back.'); };
$('share').onclick = async () => {
  try {
    const json = JSON.stringify(ser()); let data;
    if (window.CompressionStream) { const cs = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw')); data = 'z' + b64(new Uint8Array(await new Response(cs).arrayBuffer())); } else data = 'j' + b64(new TextEncoder().encode(json));
    const url = location.href.split('#')[0] + '#c=' + data; history.replaceState(null, '', url);
    await navigator.clipboard.writeText(url); toast('Link copied — it contains the whole circuit.', 'good');
  } catch (e) { toast('Link is in the address bar — copy it from there.', 'good'); }
};
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0));
async function fromHash() {
  const m = location.hash.match(/^#c=([zj])(.+)$/); if (!m) return null;
  try { const u8 = unb64(m[2]); if (m[1] === 'j') return JSON.parse(new TextDecoder().decode(u8)); const ds = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw')); return JSON.parse(await new Response(ds).text()); } catch (e) { return null; }
}

// ---------- palette ----------
const PAL = [
  ['Sources', [['battery', '9 V battery', { chem: '9V' }], ['battery', 'Li-ion cell', { chem: 'li' }], ['battery', 'Car battery', { chem: 'lead' }], ['supply', 'Lab supply'], ['acsrc', 'Signal gen.', { Vpk: 5, f: 1000, r: 50 }], ['acsrc', 'Mains 230 V~', { Vpk: 325, f: 50, r: 0.5 }], ['ground', 'Ground']]],
  ['Passive', [['resistor', 'Resistor'], ['pot', 'Potentiometer'], ['capacitor', 'Ceramic cap'], ['ecap', 'Electrolytic'], ['inductor', 'Inductor']]],
  ['Protection & switching', [['fuse', 'Fuse'], ['switch', 'Toggle switch'], ['button', 'Push button'], ['spdt', 'Changeover'], ['relay', 'Relay']]],
  ['Semiconductors', [['diode', 'Diode'], ['zener', 'Zener'], ['led', 'Red LED', { color: 'red' }], ['led', 'Blue LED', { color: 'blue' }], ['npn', 'NPN BJT'], ['pnp', 'PNP BJT'], ['nmos', 'N-MOSFET'], ['pmos', 'P-MOSFET']]],
  ['Loads', [['lamp', 'Lamp 12 V'], ['motor', 'Motor + fan', { rotor: 'fan' }], ['motor', 'Motor + gear', { rotor: 'wheel' }], ['motor', 'Flywheel', { rotor: 'flywheel' }]]],
  ['Instruments', [['voltmeter', 'Voltmeter'], ['ammeter', 'Ammeter']]],
  ['Logic', [['logicsw', 'Input'], ['clock', 'Clock'], ['probe', 'Probe'], ['hexdisp', 'Hex display'], ['not', 'NOT'], ['buf', 'Buffer'], ['and', 'AND'], ['or', 'OR'], ['nand', 'NAND'], ['nor', 'NOR'], ['xor', 'XOR'], ['xnor', 'XNOR'], ['dff', 'D flip-flop']]],
];
function drawIcon(cv, type, props) {
  const d = 2, c = cv.getContext('2d'); cv.width = 72 * d; cv.height = 44 * d;
  const g = { type, x: 0, y: 0, rot: 0, props: { ...DEFS[type].props, ...props }, st: { T: 25, lum: 1, out: true, lv: 1, n: 10, w: 0, ang: 0.4, Tk: 2400, q: true }, pinV: DEFS[type].pins.map(() => 0), pinI: DEFS[type].pins.map(() => 0) };
  if (type === 'lamp') g.st.lum = 0.9;
  const b = DEFS[type].bbox, pts = DEFS[type].pins; let x0 = Math.min(b[0], ...pts.map(p => p[0])), x1 = Math.max(b[2], ...pts.map(p => p[0])), y0 = Math.min(b[1], ...pts.map(p => p[1])), y1 = Math.max(b[3], ...pts.map(p => p[1]));
  if (type === 'motor' && props.rotor === 'fan') { x0 = Math.min(x0, -2.2); x1 = Math.max(x1, 2.2); y0 = -2.2; y1 = 2.2; }
  const s = Math.min(68 / (x1 - x0), 40 / (y1 - y0)) * d;
  c.setTransform(s, 0, 0, s, (72 * d - (x0 + x1) * s) / 2, (44 * d - (y0 + y1) * s) / 2);
  c.strokeStyle = '#8b97a3'; c.lineWidth = 0.12; c.lineCap = 'round'; const le = LEADS[type];
  pts.forEach((p, k) => { c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(le[k][0], le[k][1]); c.stroke(); });
  try { D[type](c, g, { rot: 0, flip: false }); } catch (e) { console.error(type, e); }
}
function buildPalette() {
  const el = $('palette'); el.innerHTML = '';
  for (const [grp, items] of PAL) {
    const h = document.createElement('h3'); h.textContent = grp; el.appendChild(h);
    const box = document.createElement('div'); box.className = 'tiles'; el.appendChild(box);
    for (const [type, name, props = {}] of items) {
      const t = document.createElement('button'); t.className = 'tile'; t.type = 'button'; t.title = DEFS[type].name + ' — click, then click on the bench (or drag it in)';
      const cv = document.createElement('canvas'); t.appendChild(cv); t.appendChild(document.createTextNode(name)); box.appendChild(t);
      drawIcon(cv, type, props);
      const pl = { type, props, name };
      t.addEventListener('pointerdown', e => { e.preventDefault(); audio(); S.placing = pl; S.ghostRot = 0; S.chain = null; markTiles(); S.palDrag = { pl, id: e.pointerId }; });
    }
  }
}
function markTiles() { document.querySelectorAll('.tile').forEach((t, i) => { const flat = PAL.flatMap(g => g[1]); const it = flat[i]; t.classList.toggle('on', !!(S.placing && S.placing.name === it[1])); }); }
addEventListener('pointermove', e => { if (S.palDrag) { const r = board.getBoundingClientRect(); S.mouse = [e.clientX - r.left, e.clientY - r.top]; } });
addEventListener('pointerup', e => {
  if (!S.palDrag) return; const pd = S.palDrag; S.palDrag = null;
  const r = board.getBoundingClientRect();
  if (e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) { const [wx, wy] = S2W(e.clientX - r.left, e.clientY - r.top); placePart(pd.pl, snap(wx), snap(wy), S.ghostRot); S.placing = null; markTiles(); }
});

// ---------- inspector ----------
let inspDirty = true, inspFor = null, inspT = 0;
function stateChip(p) {
  const st = p.st || {};
  if (st.broken) return ['bad', String(st.broken === true ? 'broken' : st.broken).toUpperCase()];
  if (st.rotorGone) return ['bad', 'ROTOR GONE'];
  if (st.arc) return ['warn', 'ARCING'];
  if (st.T > (SMOKE_T[p.type] || 120)) return ['bad', 'SMOKING'];
  if (st.T > 70) return ['warn', 'HOT ' + st.T.toFixed(0) + ' °C'];
  return ['ok', 'OK'];
}
function ctlFor(p, m) {
  const id = 'pr-' + m.k, v = p.props[m.k];
  if (m.opts) return `<div class="ctl"><div class="top"><label for="${id}">${m.label}</label></div><select id="${id}" data-k="${m.k}">${m.opts.map(([val, lab]) => `<option value="${val}"${String(val) === String(v) ? ' selected' : ''}>${lab}</option>`).join('')}</select></div>`;
  if (m.bool) return `<div class="ctl inline"><label for="${id}">${m.label}</label><button class="tg" id="${id}" data-k="${m.k}" data-bool="1" aria-pressed="${!!v}" aria-label="${m.label}"></button></div>`;
  const s = sliderOf(m, v);
  return `<div class="ctl"><div class="top"><label for="${id}">${m.label}</label><span class="num"><input type="text" id="${id}t" data-k="${m.k}" value="${fmtProp(m, v)}" aria-label="${m.label} value"></span></div><input type="range" id="${id}" data-k="${m.k}" min="0" max="1000" value="${s}" style="--p:${s / 10}%;--c:var(--vio)"></div>`;
}
const sliderOf = (m, v) => Math.round(1000 * clamp(m.log ? Math.log(v / m.min) / Math.log(m.max / m.min) : (v - m.min) / (m.max - m.min), 0, 1));
const fromSlider = (m, s) => { const f = s / 1000; let v = m.log ? m.min * Math.pow(m.max / m.min, f) : m.min + (m.max - m.min) * f; if (m.log) { const e = Math.pow(10, Math.floor(Math.log10(v)) - 1); v = Math.round(v / e) * e; } else if (m.step) v = Math.round(v / m.step) * m.step; return +v.toPrecision(6); };
const fmtProp = (m, v) => m.unit && m.unit.length && !['', 'rpm'].includes(m.unit) ? eng(v, m.unit).replace(' ', ' ') : (+v).toString();
function inspector(force) {
  const el = $('insp'), sel = S.sel && byId(S.sel);
  if (!sel) {
    if (inspFor === 'none' && !force) return; inspFor = 'none';
    const bad = E.parts.filter(p => p.st && (p.st.broken || p.st.rotorGone));
    el.innerHTML = `<h2>Inspector</h2><p class="empty">Select a part to see its live voltage, current, power and temperature, the physics behind it, and its settings.</p>
      ${bad.length ? `<h3>Damaged parts</h3>${bad.map(p => `<div class="row"><span class="dot bad"></span><span class="nm">${p.label} <small>${DEFS[p.type].name} — ${p.st.broken || 'rotor destroyed'}</small></span><button class="btn fix" data-fix="${p.id}" style="height:28px">Repair</button></div>`).join('')}` : ''}
      <h3>Getting started</h3><p class="learn">Pick an experiment from the menu at the top, or a part from the palette on the left. Drag from any pin to draw a wire. Every circuit needs a closed loop through a source.</p>
      <p class="learn"><b>Wire colours</b> show potential: amber above ground, cyan below, grey near 0 V. <b>Moving dots</b> show conventional current, faster for larger currents. <b>Red rings</b> mark pins that are not connected to anything.</p>`;
    return;
  }
  if (!sel.type) { // wire
    if (inspFor === sel.id && !force) return; inspFor = sel.id;
    const v = E.keyV(sel.x1, sel.y1);
    el.innerHTML = `<h2>Wire</h2><dl class="read"><dt>Node voltage</dt><dd data-live="wv">${v == null ? '—' : eng(v, 'V')}</dd><dt>Current</dt><dd data-live="wi">${eng(sel._I || 0, 'A')}</dd><dt>Temperature</dt><dd data-live="wt">${(sel.T || 25).toFixed(0)} °C</dd><dt>Length</dt><dd>${Math.hypot(sel.x2 - sel.x1, sel.y2 - sel.y1).toFixed(0)} units</dd></dl>
      <p class="learn">Hook-up wire: an ideal conductor in the solver, but it still heats as I²R (≈ 10 mΩ). It is good for ~7 A; at tens of amps the insulation smokes, at hundreds the copper melts.</p>
      <div class="acts"><button class="btn danger" data-act="del">Delete wire</button></div>`;
    return;
  }
  const p = sel, d = DEFS[p.type];
  if (inspFor !== p.id || force) {
    inspFor = p.id;
    const opts = scopeOpts(p);
    el.innerHTML = `<div class="ttl"><input id="lbl" value="${p.label}" aria-label="Label" spellcheck="false"><span class="state" id="stchip"></span></div>
      <div class="kind">${d.name}${valueText(p) ? ' · ' + valueText(p) : ''}</div>
      <dl class="read" id="rd"></dl>
      <div class="formula" id="fm"></div>
      ${d.meta.length ? `<h3>Settings</h3><div class="props" id="props">${d.meta.map(m => ctlFor(p, m)).join('')}</div>` : ''}
      <div class="acts">
        ${d.interact === 'toggle' ? `<button class="btn on" data-act="toggle">Flip switch</button>` : ''}
        ${opts.map(([q, lab]) => `<button class="btn" data-scope="${q}">Scope ${lab}</button>`).join('')}
      </div>
      <div class="acts"><button class="btn fix" data-act="fix" id="fixBtn">Repair</button><button class="btn" data-act="rot">Rotate</button><button class="btn" data-act="flip">Mirror</button><button class="btn" data-act="dup">Duplicate</button><button class="btn danger" data-act="del">Delete</button></div>
      <h3>How it works</h3><p class="learn">${d.learn}</p>`;
    $('lbl').addEventListener('change', e => { snapshot(); p.label = e.target.value.trim().slice(0, 12) || p.label; changed(); });
    const props = $('props');
    if (props) {
      props.addEventListener('input', e => {
        const k = e.target.dataset.k; if (!k) return; const m = d.meta.find(m => m.k === k);
        if (e.target.type === 'range') { const v = fromSlider(m, +e.target.value); p.props[k] = v; e.target.style.setProperty('--p', e.target.value / 10 + '%'); const t = $('pr-' + k + 't'); if (t) t.value = fmtProp(m, v); E.be = 2; save(); }
      });
      props.addEventListener('change', e => {
        const k = e.target.dataset.k; if (!k) return; const m = d.meta.find(m => m.k === k);
        if (e.target.tagName === 'SELECT') { const raw = e.target.value; p.props[k] = isNaN(+raw) ? raw : +raw; }
        else if (e.target.type === 'text') { const v = parseEng(e.target.value); if (isFinite(v)) { p.props[k] = m.log ? clamp(v, m.min, m.max) : v; const r = $('pr-' + k); if (r) { r.value = sliderOf(m, p.props[k]); r.style.setProperty('--p', r.value / 10 + '%'); } } e.target.value = fmtProp(m, p.props[k]); }
        else return;
        E.be = 2; save(); inspector(true);
      });
      props.addEventListener('click', e => { const b = e.target.closest('[data-bool]'); if (!b) return; p.props[b.dataset.k] = !p.props[b.dataset.k]; b.setAttribute('aria-pressed', p.props[b.dataset.k]); E.be = 2; save(); });
    }
  }
  // live part
  const [cls, txt] = stateChip(p), chip = $('stchip'); chip.className = 'state ' + cls; chip.textContent = txt;
  $('fixBtn').style.display = (p.st.broken || p.st.rotorGone || p.st.T > 60) ? '' : 'none';
  try { $('rd').innerHTML = (d.info ? d.info(p) : []).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join(''); $('fm').innerHTML = d.explain ? d.explain(p) : ''; $('fm').style.display = d.explain ? '' : 'none'; } catch (e) { }
}
$('insp').addEventListener('click', e => {
  const sel = S.sel && byId(S.sel), fix = e.target.closest('[data-fix]');
  if (fix) { const p = byId(fix.dataset.fix); if (p) repair(p); inspector(true); return; }
  const b = e.target.closest('[data-act],[data-scope]'); if (!b || !sel) return;
  if (b.dataset.scope) { addTrace(sel.id, b.dataset.scope); return; }
  switch (b.dataset.act) {
    case 'del': deleteSel(); break; case 'rot': rotateSel(1); break; case 'flip': flipSel(); break; case 'dup': dupSel(); break;
    case 'fix': repair(sel); break; case 'toggle': sel.props.on = !sel.props.on; E.be = 2; SND.click(); save(); break;
  }
  inspector(true);
});

// ---------- KPIs, brief, experiments ----------
function srcPower() { let P = 0; for (const p of E.parts) if ((p.type === 'battery' || p.type === 'supply' || p.type === 'acsrc') && p.pinI) P -= p.pinI[0] * (p.pinV[0] - p.pinV[1]); return P; }
let Pavg = 0;
function kpis() {
  let hot = null, bad = 0;
  if (S.tAcc > 0) { Pavg = S.eAcc / S.tAcc; S.eAcc = 0; S.tAcc = 0; } else if (S.paused) Pavg = srcPower();
  const Psrc = Pavg;
  for (const p of E.parts) {
    if (p.st && (p.st.broken || p.st.rotorGone)) bad++;
    if (p.st && (!hot || p.st.T > hot.st.T) && DEFS[p.type].pins.length && p.type !== 'ground') hot = p;
  }
  bad += E.wires.filter(w => w.broken).length;
  const it = E.stats.steps ? E.stats.iters / E.stats.steps : 0;
  const rows = [
    ['Sim time', fmtT(E.t), ''],
    ['Source power', eng(Psrc, 'W'), ''],
    ['Hottest part', hot ? hot.st.T.toFixed(0) : '—', hot ? '°C ' + hot.label : ''],
    ['Damaged', String(bad), bad ? 'parts / wires' : 'all healthy'],
    ['Solver', it.toFixed(1), 'Newton it/step'],
    ['Circuit', String(E.n || 0), `nodes · ${E.parts.length} parts`],
  ];
  $('kpis').innerHTML = rows.map(([k, v, s], i) => `<div class="kpi${i === 3 && bad ? ' hero' : ''}"><div class="k">${k}</div><div class="v"${i === 3 && bad ? ' style="color:var(--crit)"' : ''}>${v}<small>${s}</small></div></div>`).join('');
  const ph = $('phase'); ph.className = 'phase ' + (bad ? 'bad' : S.paused ? '' : 'run'); ph.textContent = bad ? 'FAULT' : S.paused ? 'PAUSED' : 'RUNNING';
  if (alarmT && performance.now() - alarmT > 12000) { $('alarm').textContent = ''; alarmT = 0; }
  const slow = !S.paused && S.rtf < 0.85;
  $('clock').textContent = fmtT(E.t); $('dtv').textContent = eng(1e-4 * S.speed, 's') + (slow ? ` · ${Math.round(S.rtf * 100)} % speed` : '');
}
function brief() {
  const i = EX.findIndex(x => x.id === S.ex), x = EX[i] || EX[0], meta = S.exMeta || {};
  $('brief').innerHTML = `<div class="phead"><h2>Experiment</h2><span class="note" style="margin:0">${i + 1} / ${EX.length}</span></div>
    <h3>${x.title}</h3><div class="sub">${x.sub}</div><p>${meta.goal || ''}</p>
    <div class="nav"><button class="btn" data-ex="${EX[(i - 1 + EX.length) % EX.length].id}">← Previous</button><button class="btn" data-ex="${x.id}">Reset</button><button class="btn primary" data-ex="${EX[(i + 1) % EX.length].id}">Next →</button></div>`;
}
$('brief').addEventListener('click', e => { const b = e.target.closest('[data-ex]'); if (b) loadEx(b.dataset.ex); });
EX.forEach(x => $('exSel').add(new Option(x.title, x.id)));
$('exSel').onchange = e => loadEx(e.target.value);
function resetSim() { E.t = 0; E.events = []; E.stats = { iters: 0, steps: 0, fail: 0 }; E.x = null; E.dirtyNet = true; fx.length = 0; $('log').innerHTML = ''; $('alarm').textContent = ''; }
function loadEx(id, push = true) {
  const x = EX.find(e => e.id === id) || EX[0]; const c = x.build();
  if (push && (E.parts.length || E.wires.length)) snapshot();
  E.parts = c.parts; E.wires = c.wires; S.ex = x.id; S.exMeta = c; $('exSel').value = x.id;
  resetSim(); traces = []; (c.scope || []).forEach(([pid, q]) => addTrace(pid, q)); renderTraceList();
  S.sel = c.focus || null; inspDirty = true; inspFor = null;
  E.build(); fit(); brief(); save();
  setWin(x.id === 'counter' ? 10 : x.id === 'pwm' || x.id === 'kick' ? 0.1 : x.id === 'rc' || x.id === 'motor' ? 10 : 1);
  log(`Loaded “${x.title}”.`, 'auto', 0);
}
function fit() {
  if (!E.parts.length && !E.wires.length) { view.z = 26; view.ox = BW / 2; view.oy = BH / 2; return; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of E.parts) { const b = partAABB(p); x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1] - 1); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
  for (const w of E.wires) { x0 = Math.min(x0, w.x1, w.x2); x1 = Math.max(x1, w.x1, w.x2); y0 = Math.min(y0, w.y1, w.y2); y1 = Math.max(y1, w.y1, w.y2); }
  const padT = 70, pad = 40, z = clamp(Math.min((BW - 2 * pad) / (x1 - x0 + 2), (BH - padT - pad) / (y1 - y0 + 2)), 8, 46);
  view.z = z; view.ox = BW / 2 - (x0 + x1) / 2 * z; view.oy = padT + (BH - padT - pad) / 2 - (y0 + y1) / 2 * z;
}

// ---------- main loop ----------
let last = performance.now(), uiT = 0;
function frame(now) {
  const real = clamp((now - last) / 1000, 0, 0.05); last = now;
  if (!S.paused) {
    const dt = 1e-4 * S.speed, want = Math.max(1, Math.round(real * S.speed / dt)), t0 = performance.now(); let k = 0;
    try {
      for (; k < want; k++) { if (E.dirtyNet) E.build(); E.step(dt); recordScope(); S.eAcc = (S.eAcc || 0) + srcPower() * dt; S.tAcc = (S.tAcc || 0) + dt; if ((k & 7) === 7 && performance.now() - t0 > 10) { k++; break; } }
    } catch (e) { console.error(e); }
    S.rtf += ((k * dt) / (real * S.speed || 1) - S.rtf) * 0.1;
    for (const p of E.parts) if (p.type === 'acsrc') p.st.t = E.t;
  }
  while (E.events.length) onEvent(E.events.shift());
  stepFx(real); emitters(S.paused ? 0 : real);
  try { render(real); } catch (e) { console.error(e); fx.length = 0; }
  if (now - uiT > 110) { uiT = now; kpis(); inspector(inspDirty); inspDirty = false; drawScope(); if (S.hover) hudFor(); }
  requestAnimationFrame(frame);
}

// ---------- boot ----------
async function boot() {
  sizeBoard(); buildPalette(); setTool('select'); setSpeed(1); setWin(1); renderTraceList();
  const shared = await fromHash();
  let saved = null; try { saved = JSON.parse(localStorage.getItem('aps-circuitlab-v1') || 'null'); } catch (e) { }
  const src = shared || saved;
  if (src && src.parts) {
    restore(src, false); S.ex = src.ex || 'blank'; const x = EX.find(e => e.id === S.ex); S.exMeta = x ? x.build() : {}; $('exSel').value = S.ex;
    E.build(); fit(); brief(); log(shared ? 'Loaded a shared circuit.' : 'Restored your bench from last time.', 'auto', 0);
    autoLabel(E.parts);
  } else loadEx('led', false);
  requestAnimationFrame(t => { last = t; frame(t); });
}
boot();
window.CircuitLab = { engine: E, state: S, view, W2S, S2W, loadEx };
})();
