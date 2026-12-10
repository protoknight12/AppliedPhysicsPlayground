// Drone Workshop — missions: design targets checked live against the analysis, plus a flight objective.
// check(R, b, ctx) returns [{ ok, text }]; flight goals are tracked by the flight loop (ctx.flight).
const fmt = (x, d = 0) => (x == null || !isFinite(x) ? '—' : x.toFixed(d));
export const MISSIONS = [
  { id: 'free', name: 'Free build', types: null, brief: 'Build anything. Every readout is live; take it to the field when it\'s assembled.', checks: () => [] },
  { id: 'hover', name: 'First hover', types: ['camera', 'fpv'], budget: 600, brief: 'Build any multirotor under $600 and hold a hover for 30 s, then land on the pad.',
    checks: (R) => [{ ok: R.price <= 600, text: `Cost ≤ $600 (now $${fmt(R.price)})` }, { ok: R.tw >= 1.6, text: `Thrust-to-weight ≥ 1.6 (now ${fmt(R.tw, 2)})` }],
    flight: { hover: 30, pad: true } },
  { id: 'sub250', name: 'Sub-250 g FPV', types: ['fpv'], budget: 320, brief: 'A registration-free FPV quad: under 250 g ready to fly, punchy, and at least 4 minutes of mixed flying.',
    checks: (R) => [{ ok: R.mass * 1000 < 250, text: `All-up weight < 250 g (now ${fmt(R.mass * 1000)} g)` }, { ok: R.tw >= 4, text: `Thrust-to-weight ≥ 4 (now ${fmt(R.tw, 1)})` }, { ok: R.mixedTime >= 240, text: `Mixed flight ≥ 4:00 (now ${mmss(R.mixedTime)})` }, { ok: R.price <= 320, text: `Cost ≤ $320 (now $${fmt(R.price)})` }],
    flight: { airborne: 45 } },
  { id: 'race', name: 'Gate race', types: ['fpv'], budget: 450, brief: 'Under $450, thrust-to-weight of 7 or more — then fly the six-gate course in the field. Fastest lap wins.',
    checks: (R) => [{ ok: R.tw >= 7, text: `Thrust-to-weight ≥ 7 (now ${fmt(R.tw, 1)})` }, { ok: R.price <= 450, text: `Cost ≤ $450 (now $${fmt(R.price)})` }],
    flight: { gates: true } },
  { id: 'mapping', name: '20-minute mapping', types: ['camera', 'vtol'], budget: 1800, brief: 'Carry the 24 MP mapping camera with GPS and an autopilot for at least 20 minutes, under $1800.',
    checks: (R, b) => [{ ok: b.camera && b.camera.mapping, text: 'Mapping camera fitted' }, { ok: b.gps && b.gps.gps && b.fc && b.fc.gps, text: 'GPS + autopilot' }, { ok: R.mixedTime >= 1200, text: `Endurance ≥ 20:00 (now ${mmss(R.mixedTime)})` }, { ok: R.price <= 1800, text: `Cost ≤ $1800 (now $${fmt(R.price)})` }],
    flight: { airborne: 60 } },
  { id: 'heavy', name: 'Heavy lift 2 kg', types: ['camera'], budget: 2500, brief: 'Lift the 2 kg payload box with hover throttle at 60 % or less and hover it for 30 s.',
    checks: (R, b) => [{ ok: b.payload && b.payload.mass >= 2000, text: '2 kg payload fitted' }, { ok: R.hoverU <= 0.6, text: `Hover throttle ≤ 60 % (now ${fmt(R.hoverU * 100)} %)` }, { ok: R.price <= 2500, text: `Cost ≤ $2500 (now $${fmt(R.price)})` }],
    flight: { hover: 30 } },
  { id: 'redundant', name: 'Survive a motor failure', types: ['camera'], budget: 2000, brief: 'Build a multirotor that keeps flying when a motor quits. The field test kills one motor 15 s after take-off.',
    checks: (R, b) => [{ ok: b.frame && b.frame.arms >= 6, text: 'Six or more motors' }, { ok: R.tw >= 2.2, text: `Thrust-to-weight ≥ 2.2 (now ${fmt(R.tw, 2)}) — the rest must carry it` }],
    flight: { failAt: 15, airborne: 40 } },
  { id: 'longwing', name: 'Long-range wing', types: ['wing'], budget: 600, brief: 'A hand-launchable plane (stall ≤ 11 m/s) with 40 km still-air range, under $600.',
    checks: (R) => [{ ok: R.vs <= 11, text: `Stall speed ≤ 11 m/s (now ${fmt(R.vs, 1)})` }, { ok: R.range >= 40000, text: `Range ≥ 40 km (now ${fmt(R.range / 1000, 1)} km)` }, { ok: R.price <= 600, text: `Cost ≤ $600 (now $${fmt(R.price)})` }],
    flight: { airborne: 60 } },
  { id: 'vtolsurvey', name: 'VTOL survey', types: ['vtol'], budget: 2500, brief: 'A quadplane with 45 minutes of mission time (90 s of hovering included) and 2 km of radio range.',
    checks: (R) => [{ ok: R.vtolMission >= 2700, text: `Mission time ≥ 45:00 (now ${mmss(R.vtolMission)})` }, { ok: (R.radio || 0) >= 2, text: `Radio range ≥ 2 km (now ${fmt(R.radio, 1)} km)` }, { ok: R.price <= 2500, text: `Cost ≤ $2500 (now $${fmt(R.price)})` }],
    flight: { transition: true } },
];
export function mmss(s) { if (!isFinite(s) || s == null) return '—'; s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
