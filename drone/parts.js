// Drone Workshop — parts catalogue, tools and the build-step generator.
// Every number is in SI-ish hobby units: mass g, current A, resistance Ω, size mm / inch, price USD.
// Values are typical for real hobby parts of each class (generic names, no brands).

export const TYPES = {
  camera: { name: 'Camera multirotor', short: 'Multirotor', blurb: 'Stable GPS-capable camera, mapping and heavy-lift copters' },
  fpv: { name: 'FPV quad', short: 'FPV', blurb: 'Light, violent racers, freestyle and long-range quads flown through goggles' },
  wing: { name: 'Fixed-wing', short: 'Fixed-wing', blurb: 'Planes and flying wings: efficient, fast, need speed to stay up' },
  vtol: { name: 'Quadplane VTOL', short: 'VTOL', blurb: 'Hovers on four lift motors, transitions to wing-borne cruise on a pusher' },
};

// ---------- tools ----------
// key: keyboard shortcut. desc is shown in the tool tip.
export const TOOLS = [
  { id: 'hex15', name: '1.5 mm hex', key: '1', desc: 'Hex driver for M2 screws: micro motors, 20×20 stacks, FPV cameras' },
  { id: 'hex20', name: '2.0 mm hex', key: '2', desc: 'Hex driver for M3 screws: 5–7" motors, 30.5 stacks, FPV frames' },
  { id: 'hex25', name: '2.5 mm hex', key: '3', desc: 'Hex driver for M3 cap screws on big frames and large motors' },
  { id: 'phillips', name: 'Phillips', key: '4', desc: 'Phillips screwdriver: motor firewall mounts, servo arms' },
  { id: 'iron', name: 'Soldering iron', key: '5', desc: 'Soldering iron at 380 °C: motor wires, battery lead, receivers, VTX' },
  { id: 'propwrench', name: 'Prop wrench', key: '6', desc: '8 / 10 mm socket for M5 / M6 prop nuts' },
  { id: 'zipties', name: 'Zip ties', key: '7', desc: 'Antennas, single ESCs on arms, receiver leads' },
  { id: 'strap', name: 'Battery strap', key: '8', desc: 'Kevlar battery strap / Velcro: batteries and wing FCs' },
  { id: 'glue', name: 'Glue gun', key: '9', desc: 'Hot glue / foam-safe CA: servos and wing joiners on foam airframes' },
  { id: 'pliers', name: 'Pliers', key: '0', desc: 'Needle-nose pliers: Z-bends, control rods and clevises' },
  { id: 'threadlock', name: 'Threadlocker', key: 'T', desc: 'Blue (medium) threadlocker on metal-to-metal screws. Optional — but vibration loosens screws without it' },
  { id: 'smoke', name: 'Smoke stopper', key: 'K', desc: 'Current-limited first power-up: a short circuit lights the bulb instead of frying the ESC. Optional' },
  { id: 'hands', name: 'Hands', key: 'H', desc: 'Plug-in connectors and clip-on parts' },
];
export const TOOL = Object.fromEntries(TOOLS.map(t => [t.id, t]));

// ---------- frames / airframes ----------
// mounts: motor bolt patterns the arms accept; stacks: FC/ESC mounting patterns; maxProp in inches
// arm: centre-to-motor distance (m); cda: drag area of the bare frame (m²)
export const FRAMES = [
  { id: 'f3', type: 'fpv', name: '3" toothpick 130 mm', mass: 26, price: 30, arms: 4, arm: 0.065, maxProp: 3.1, mounts: ['9x9', '12x12'], stacks: ['20x20'], screw: 'hex15', cda: 0.006, maxAUW: 300, desc: 'Ultralight 3 mm carbon. Sub-250 g friendly.' },
  { id: 'f5', type: 'fpv', name: '5" freestyle 225 mm', mass: 118, price: 55, arms: 4, arm: 0.1125, maxProp: 5.3, mounts: ['16x16'], stacks: ['20x20', '30.5'], screw: 'hex20', cda: 0.011, maxAUW: 900, desc: '5 mm arms, the all-round standard size.' },
  { id: 'f7', type: 'fpv', name: '7" long-range 295 mm', mass: 165, price: 75, arms: 4, arm: 0.1475, maxProp: 7.5, mounts: ['16x16', '19x19'], stacks: ['30.5'], screw: 'hex20', cda: 0.014, maxAUW: 1400, desc: 'Stretched-X for cruising kilometres out.' },
  { id: 'f450', type: 'camera', name: '450 mm camera quad', mass: 300, price: 45, arms: 4, arm: 0.225, maxProp: 10.5, mounts: ['16x19', '19x19', '19x25'], stacks: ['30.5', '45'], screw: 'hex25', cda: 0.035, maxAUW: 2500, gear: true, desc: 'Glass-fibre plates, aluminium landing gear.' },
  { id: 'f550', type: 'camera', name: '550 mm hexacopter', mass: 520, price: 90, arms: 6, arm: 0.275, maxProp: 10.5, mounts: ['16x19', '19x19', '19x25'], stacks: ['30.5', '45'], screw: 'hex25', cda: 0.05, maxAUW: 4500, gear: true, desc: 'Six arms: it can survive a motor failure.' },
  { id: 'f680', type: 'camera', name: '680 mm folding heavy-lift quad', mass: 760, price: 140, arms: 4, arm: 0.34, maxProp: 15.5, mounts: ['19x25', '25x25', '30x30'], stacks: ['30.5', '45'], screw: 'hex25', cda: 0.07, maxAUW: 7000, gear: true, desc: 'Carbon tubes, folding arms, 15" props.' },
  { id: 'f1000', type: 'camera', name: '1000 mm octocopter', mass: 1750, price: 320, arms: 8, arm: 0.5, maxProp: 15.5, mounts: ['25x25', '30x30'], stacks: ['45'], screw: 'hex25', cda: 0.12, maxAUW: 16000, gear: true, desc: 'Eight motors for cinema payloads and redundancy.' },
  // fixed-wing: span m, area m², mac m, cd0, e (Oswald), clmax, cg range as fraction of MAC from the leading edge, np: neutral point (frac MAC)
  { id: 'w_trainer', type: 'wing', name: '1.2 m foam trainer', mass: 380, price: 60, span: 1.2, area: 0.24, mac: 0.2, cd0: 0.05, e: 0.75, clmax: 1.25, cgRange: [0.25, 0.33], np: 0.42, maxProp: 9.5, tractor: true, servos: 3, desc: 'High wing, dihedral, forgiving.' },
  { id: 'w_flying', type: 'wing', name: '0.9 m flying wing', mass: 260, price: 45, span: 0.9, area: 0.2, mac: 0.25, cd0: 0.03, e: 0.8, clmax: 0.95, cgRange: [0.18, 0.24], np: 0.28, maxProp: 6.5, tractor: false, servos: 2, desc: 'Elevons, pusher prop, fast and tricky.' },
  { id: 'w_lr', type: 'wing', name: '1.8 m long-range FPV plane', mass: 900, price: 160, span: 1.8, area: 0.36, mac: 0.21, cd0: 0.034, e: 0.8, clmax: 1.3, cgRange: [0.27, 0.33], np: 0.44, maxProp: 10.5, tractor: false, servos: 4, desc: 'Twin-boom pusher with room for big Li-ion packs.' },
  { id: 'w_glider', type: 'wing', name: '2.0 m motor-glider', mass: 720, price: 130, span: 2.0, area: 0.38, mac: 0.19, cd0: 0.019, e: 0.86, clmax: 1.35, cgRange: [0.3, 0.36], np: 0.47, maxProp: 11, tractor: true, servos: 4, desc: 'Aspect ratio 10.5: sips power, glides forever.' },
  // VTOL quadplane: wing + 4 lift arms (arm length) + pusher
  { id: 'v_16', type: 'vtol', name: '1.6 m quadplane', mass: 1350, price: 260, span: 1.6, area: 0.33, mac: 0.21, cd0: 0.042, e: 0.78, clmax: 1.25, cgRange: [0.25, 0.32], np: 0.42, arms: 4, arm: 0.33, maxProp: 13, maxPusher: 10.5, mounts: ['16x19', '19x19', '19x25', '25x25'], stacks: ['30.5', '45'], servos: 4, desc: 'Lift booms add drag in cruise — the price of hovering.' },
  { id: 'v_24', type: 'vtol', name: '2.4 m mapping VTOL', mass: 2600, price: 520, span: 2.4, area: 0.62, mac: 0.26, cd0: 0.038, e: 0.8, clmax: 1.3, cgRange: [0.26, 0.32], np: 0.43, arms: 4, arm: 0.46, maxProp: 16, maxPusher: 13, mounts: ['19x25', '25x25', '30x30'], stacks: ['30.5', '45'], servos: 4, desc: 'Survey-class: an hour in the air on Li-ion.' },
];

// ---------- motors ----------
// kv rpm/V, rm Ω (winding), i0 no-load A, imax A (10 s burst), cells [min,max], mount pattern, screw tool
export const MOTORS = [
  { id: 'm1404', name: '1404 3800KV', kv: 3800, rm: 0.19, i0: 0.6, imax: 14, cells: [3, 4], mount: '9x9', screw: 'hex15', mass: 9, price: 14, size: 14 },
  { id: 'm1404b', name: '1404 2750KV', kv: 2750, rm: 0.29, i0: 0.4, imax: 11, cells: [4, 6], mount: '9x9', screw: 'hex15', mass: 9.5, price: 14, size: 14 },
  { id: 'm2207a', name: '2207 1950KV', kv: 1950, rm: 0.065, i0: 1.4, imax: 45, cells: [5, 6], mount: '16x16', screw: 'hex20', mass: 33, price: 22, size: 22 },
  { id: 'm2207b', name: '2207 2750KV', kv: 2750, rm: 0.04, i0: 2.0, imax: 50, cells: [3, 4], mount: '16x16', screw: 'hex20', mass: 33, price: 22, size: 22 },
  { id: 'm2806', name: '2806.5 1300KV', kv: 1300, rm: 0.085, i0: 0.9, imax: 34, cells: [6, 6], mount: '16x16', screw: 'hex20', mass: 46, price: 26, size: 28 },
  { id: 'm2216', name: '2216 920KV', kv: 920, rm: 0.11, i0: 0.5, imax: 22, cells: [3, 4], mount: '16x19', screw: 'hex25', mass: 70, price: 18, size: 28 },
  { id: 'm2814', name: '2814 900KV', kv: 900, rm: 0.065, i0: 1.0, imax: 35, cells: [3, 4], mount: '19x19', screw: 'hex25', mass: 95, price: 25, size: 35 },
  { id: 'm3508', name: '3508 580KV', kv: 580, rm: 0.12, i0: 0.5, imax: 28, cells: [4, 6], mount: '19x25', screw: 'hex25', mass: 85, price: 35, size: 42 },
  { id: 'm4114', name: '4114 400KV', kv: 400, rm: 0.11, i0: 0.6, imax: 30, cells: [6, 6], mount: '25x25', screw: 'hex25', mass: 150, price: 55, size: 46 },
  { id: 'm5010', name: '5010 360KV', kv: 360, rm: 0.085, i0: 0.7, imax: 38, cells: [6, 8], mount: '30x30', screw: 'hex25', mass: 175, price: 60, size: 56 },
  { id: 'm2212', name: '2212 1400KV (outrunner)', kv: 1400, rm: 0.085, i0: 0.9, imax: 25, cells: [2, 3], mount: '16x19', screw: 'hex25', mass: 52, price: 15, size: 28 },
];

// ---------- props ----------
// d, p inch; b blades; mass g each; price per set of 4 (fixed-wing use 1–2)
export const PROPS = [
  { id: 'p3018', name: '3×1.8×3', d: 3, p: 1.8, b: 3, mass: 2.4, price: 4 },
  { id: 'p5136', name: '5.1×3.6×3', d: 5.1, p: 3.6, b: 3, mass: 4.3, price: 5 },
  { id: 'p5143', name: '5.1×4.3×3 (aggressive)', d: 5.1, p: 4.3, b: 3, mass: 4.6, price: 5 },
  { id: 'p7035', name: '7×3.5×3', d: 7, p: 3.5, b: 3, mass: 7.5, price: 8 },
  { id: 'p1045', name: '10×4.5×2', d: 10, p: 4.5, b: 2, mass: 15, price: 8 },
  { id: 'p1238', name: '12×3.8×2 carbon', d: 12, p: 3.8, b: 2, mass: 18, price: 30 },
  { id: 'p1555', name: '15×5.5×2 carbon', d: 15, p: 5.5, b: 2, mass: 32, price: 55 },
  { id: 'p0660', name: '6×6×2 (speed)', d: 6, p: 6, b: 2, mass: 7, price: 6 },
  { id: 'p0860', name: '8×6×2 (sport)', d: 8, p: 6, b: 2, mass: 11, price: 6 },
  { id: 'p1060', name: '10×6×2 folding', d: 10, p: 6, b: 2, mass: 16, price: 14 },
];

// ---------- ESCs ----------
// cont A per channel, ch channels (4-in-1 or 1), cells range, stack pattern or 'arm' (single ESC zip-tied to an arm)
export const ESCS = [
  { id: 'e20', name: '4-in-1 20 A (20×20)', cont: 20, ch: 4, cells: [2, 4], stack: '20x20', screw: 'hex15', mass: 6, price: 30, r: 0.006 },
  { id: 'e45', name: '4-in-1 45 A (30.5)', cont: 45, ch: 4, cells: [3, 6], stack: '30.5', screw: 'hex20', mass: 14, price: 55, r: 0.004 },
  { id: 'e60', name: '4-in-1 60 A (30.5)', cont: 60, ch: 4, cells: [3, 8], stack: '30.5', screw: 'hex20', mass: 20, price: 75, r: 0.003 },
  { id: 's30', name: '30 A single ESCs', cont: 30, ch: 1, cells: [2, 4], stack: 'arm', screw: 'zipties', mass: 26, price: 14, r: 0.005 },
  { id: 's40', name: '40 A HV single ESCs', cont: 40, ch: 1, cells: [3, 6], stack: 'arm', screw: 'zipties', mass: 35, price: 25, r: 0.004 },
  { id: 's80', name: '80 A HV single ESCs', cont: 80, ch: 1, cells: [6, 12], stack: 'arm', screw: 'zipties', mass: 80, price: 45, r: 0.002 },
];

// ---------- flight controllers ----------
// gyro: has an IMU; baro: altitude hold; gps: supports GPS position hold / missions; vtol: can run quadplane transitions
export const FCS = [
  { id: 'fc_none', name: 'No flight controller', none: true, mass: 0, price: 0, cells: [1, 12], stack: 'any', desc: 'Receiver drives ESC and servos directly. Planes can fly like this; multirotors cannot.' },
  { id: 'fc_f4', name: 'F4 20×20 (gyro, OSD)', gyro: true, cells: [2, 6], stack: '20x20', screw: 'hex15', mass: 5, price: 35, desc: 'Betaflight racer board. No barometer.' },
  { id: 'fc_f7', name: 'F7 30.5 (gyro, baro, blackbox)', gyro: true, baro: true, cells: [3, 6], stack: '30.5', screw: 'hex20', mass: 8, price: 55, desc: 'Altitude hold, GPS rescue, flight logging.' },
  { id: 'fc_wing', name: 'Wing F405 (servo rails, baro)', gyro: true, baro: true, gps: true, wing: true, cells: [2, 6], stack: 'velcro', screw: 'strap', mass: 25, price: 50, desc: 'INAV-style plane FC: stabilisation, RTH, cruise.' },
  { id: 'fc_h7', name: 'H7 autopilot + power module', gyro: true, baro: true, gps: true, wing: true, vtol: true, cells: [3, 12], stack: '45', alt: '30.5', screw: 'hex20', mass: 42, price: 120, desc: 'ArduPilot-class: position hold, missions, VTOL transitions.' },
];

// ---------- radio ----------
export const RXS = [
  { id: 'rx_pwm', name: '2.4 GHz 6-ch PWM receiver', band: 2.4, range: 1.0, mass: 8, price: 12 },
  { id: 'rx_24', name: '2.4 GHz long-range nano receiver', band: 2.4, range: 6, mass: 1.5, price: 15 },
  { id: 'rx_900', name: '900 MHz long-range receiver', band: 0.9, range: 25, mass: 2.5, price: 22 },
];
export const ANTENNAS = [
  { id: 'a_stub', name: 'Bare wire stub', band: 0, gain: 0.45, mass: 0.2, price: 0, desc: 'The receiver\'s own wire, unshielded and tucked inside.' },
  { id: 'a_t24', name: '2.4 GHz T-antenna', band: 2.4, gain: 1, mass: 0.6, price: 4, desc: 'λ/2 dipole for 2.4 GHz.' },
  { id: 'a_div24', name: '2.4 GHz diversity dipoles', band: 2.4, gain: 1.35, mass: 2, price: 9, desc: 'Two dipoles at 90° — no blind orientation.' },
  { id: 'a_d900', name: '900 MHz dipole', band: 0.9, gain: 1, mass: 3, price: 7, desc: 'λ/2 dipole for 868/915 MHz: ~16 cm long.' },
];

// ---------- servos (planes & VTOL) ----------
export const SERVOS = [
  { id: 'sv9', name: '9 g analog micro', torque: 1.6, mass: 9, price: 4 },
  { id: 'sv17', name: '17 g digital metal-gear', torque: 3.5, mass: 17, price: 12 },
  { id: 'sv35', name: '35 g digital HV', torque: 9, mass: 35, price: 25 },
];

// ---------- optional payloads ----------
// w: electrical load in watts
export const EXTRAS = {
  camera: [
    { id: 'c_none', name: 'None', mass: 0, price: 0, w: 0 },
    { id: 'c_analog', name: 'Analog FPV camera + 600 mW VTX', mass: 11, price: 45, w: 4.5, fpv: true },
    { id: 'c_digital', name: 'Digital HD FPV system', mass: 32, price: 180, w: 8, fpv: true },
    { id: 'c_action', name: 'Action camera 4K', mass: 125, price: 250, w: 0 },
    { id: 'c_gimbal', name: '2-axis gimbal + 4K camera', mass: 185, price: 160, w: 5 },
    { id: 'c_mapping', name: 'Mapping camera 24 MP', mass: 320, price: 600, w: 6, mapping: true },
  ],
  gps: [
    { id: 'g_none', name: 'None', mass: 0, price: 0, w: 0 },
    { id: 'g_m10', name: 'GPS + compass module', mass: 14, price: 25, w: 0.4, gps: true },
  ],
  payload: [
    { id: 'pl_0', name: 'None', mass: 0, price: 0, w: 0 },
    { id: 'pl_500', name: 'Payload box 0.5 kg', mass: 500, price: 10, w: 0 },
    { id: 'pl_1000', name: 'Payload box 1 kg', mass: 1000, price: 10, w: 0 },
    { id: 'pl_2000', name: 'Payload box 2 kg', mass: 2000, price: 10, w: 0 },
  ],
};

// ---------- battery builder ----------
// ocv: open-circuit volts/cell vs state of charge (0..1, 11 points); cut: loaded cut-off V/cell
export const CHEM = {
  lipo: { name: 'LiPo', nom: 3.7, full: 4.2, cut: 3.3, ocv: [3.0, 3.6, 3.69, 3.74, 3.78, 3.82, 3.86, 3.93, 4.0, 4.08, 4.2] },
  lihv: { name: 'LiHV', nom: 3.8, full: 4.35, cut: 3.3, ocv: [3.0, 3.62, 3.72, 3.78, 3.83, 3.88, 3.94, 4.02, 4.11, 4.21, 4.35] },
  liion: { name: 'Li-ion', nom: 3.6, full: 4.2, cut: 2.9, ocv: [2.7, 3.3, 3.45, 3.53, 3.6, 3.67, 3.75, 3.85, 3.95, 4.06, 4.2] },
};
export const LIPO_CAPS = [450, 650, 850, 1100, 1300, 1550, 1800, 2200, 3000, 4000, 5000, 6000, 8000, 10000, 12000, 16000, 22000];
export const LIPO_C = [25, 50, 75, 100, 120, 150];
// Li-ion packs are built from cells: capacity Ah, max continuous A, internal resistance Ω, mass g
export const CELLS = [
  { id: '18650e', name: '18650 3.0 Ah (20 A)', ah: 3.0, imax: 20, r: 0.022, mass: 46, price: 5 },
  { id: '21700e', name: '21700 5.0 Ah (10 A)', ah: 5.0, imax: 10, r: 0.022, mass: 69, price: 6 },
  { id: '21700p', name: '21700 4.2 Ah (45 A)', ah: 4.2, imax: 45, r: 0.014, mass: 70, price: 8 },
];

export function makeBattery(spec) {
  const { chem = 'lipo', s = 4, cap = 1300, c = 100, cell = '21700e', p = 1 } = spec;
  const ch = CHEM[chem];
  if (chem === 'liion') {
    const ce = CELLS.find(x => x.id === cell) || CELLS[1];
    const ah = ce.ah * p, mass = ce.mass * s * p * 1.08 + 10, wh = ah * ch.nom * s;
    return { chem, s, p, cell: ce.id, ah, cap: Math.round(ah * 1000), imax: ce.imax * p, rCell: ce.r / p, r: s * ce.r / p + 0.004, mass, wh, price: Math.round(ce.price * s * p + 10),
      name: `${s}S${p}P Li-ion ${ce.name.split(' (')[0]}`, label: `${s}S${p}P ${ah.toFixed(1)}Ah`, ch };
  }
  const ah = cap / 1000, wh = ah * ch.nom * s;
  const spec_e = (chem === 'lihv' ? 168 : 160) - 0.25 * c;                // Wh/kg falls as cells are built for current
  const rCell = 0.008 * Math.pow(1.3 / ah, 0.85) * Math.pow(100 / c, 0.35);  // Ω per cell
  const mass = wh / spec_e * 1000 + 6 + 2 * s;
  return { chem, s, p: 1, ah, cap, c, imax: c * ah, rCell, r: s * rCell + 0.004, mass, wh, price: Math.round(wh * 0.5 * (1 + c / 200) + 6),
    name: `${s}S ${cap} mAh ${c}C ${ch.name}`, label: `${s}S ${cap}mAh ${c}C`, ch };
}

// ---------- slots per drone type ----------
// opt: may be left empty (or 'None'); count: how many of the part get installed
export function slotsFor(type) {
  const base = {
    camera: ['frame', 'motor', 'prop', 'esc', 'fc', 'battery', 'rx', 'antenna', 'gps', 'camera', 'payload'],
    fpv: ['frame', 'motor', 'prop', 'esc', 'fc', 'battery', 'rx', 'antenna', 'camera', 'gps'],
    wing: ['frame', 'motor', 'prop', 'esc', 'servo', 'fc', 'battery', 'rx', 'antenna', 'gps', 'camera'],
    vtol: ['frame', 'motor', 'prop', 'motor2', 'prop2', 'esc', 'servo', 'fc', 'battery', 'rx', 'antenna', 'gps', 'camera', 'payload'],
  };
  return base[type];
}
export const SLOT_NAMES = { frame: 'Frame', motor: 'Motors', prop: 'Propellers', motor2: 'Pusher motor', prop2: 'Pusher prop', esc: 'ESC', servo: 'Servos', fc: 'Flight controller', battery: 'Battery', rx: 'Receiver', antenna: 'Antenna', gps: 'GPS', camera: 'Camera', payload: 'Payload' };
export const OPTIONAL = new Set(['gps', 'camera', 'payload']);

export function optionsFor(slot, type) {
  switch (slot) {
    case 'frame': return FRAMES.filter(f => f.type === type);
    case 'motor': case 'motor2': return MOTORS;
    case 'prop': case 'prop2': return PROPS;
    case 'esc': return ESCS;
    case 'fc': return type === 'wing' ? FCS : FCS.filter(f => !f.none);
    case 'rx': return RXS;
    case 'antenna': return ANTENNAS;
    case 'servo': return SERVOS;
    case 'gps': case 'camera': case 'payload': return EXTRAS[slot];
    default: return [];
  }
}
export const findPart = (slot, id) => optionsFor(slot, 'all').concat(slot === 'frame' ? FRAMES : [], slot === 'fc' ? FCS : []).find(p => p.id === id);

// Sensible starting builds (they fly, but are not optimal).
export const PRESETS = {
  fpv: { frame: 'f5', motor: 'm2207a', prop: 'p5136', esc: 'e45', fc: 'fc_f7', battery: { chem: 'lipo', s: 6, cap: 1300, c: 100 }, rx: 'rx_24', antenna: 'a_t24', camera: 'c_analog', gps: 'g_none' },
  camera: { frame: 'f450', motor: 'm2216', prop: 'p1045', esc: 's30', fc: 'fc_h7', battery: { chem: 'lipo', s: 4, cap: 5000, c: 50 }, rx: 'rx_24', antenna: 'a_t24', gps: 'g_m10', camera: 'c_gimbal', payload: 'pl_0' },
  wing: { frame: 'w_trainer', motor: 'm2212', prop: 'p0860', esc: 's30', servo: 'sv9', fc: 'fc_wing', battery: { chem: 'lipo', s: 3, cap: 2200, c: 50 }, rx: 'rx_24', antenna: 'a_t24', gps: 'g_none', camera: 'c_none' },
  vtol: { frame: 'v_16', motor: 'm3508', prop: 'p1238', motor2: 'm3508', prop2: 'p1060', esc: 's40', servo: 'sv17', fc: 'fc_h7', battery: { chem: 'lipo', s: 6, cap: 8000, c: 25 }, rx: 'rx_900', antenna: 'a_d900', gps: 'g_m10', camera: 'c_none', payload: 'pl_0' },
};

// ---------- assembly steps ----------
// Generates the ordered build for the current parts. Each step: { id, slot, text, tool, alt: [other acceptable tools], why (wrong-tool hint), opt, skill }
export function buildSteps(type, b) {
  const S = [], f = b.frame, multi = type === 'camera' || type === 'fpv', vt = type === 'vtol', plane = type === 'wing' || vt;
  const add = st => S.push(st);
  if (!f) return S;
  if (multi) add({ id: 'frame', slot: 'frame', text: `Bolt the ${f.name} together`, tool: f.screw, hint: f.screw === 'hex15' ? 'Frame screws are M2 — 1.5 mm hex.' : f.screw === 'hex20' ? 'FPV frames use M3 button heads — 2.0 mm hex.' : 'Big frames use M3 cap screws — 2.5 mm hex.' });
  else add({ id: 'frame', slot: 'frame', text: vt ? 'Glue the wing joiner and bolt on the lift booms' : 'Glue the wing halves onto the joiner spar', tool: 'glue', hint: 'Foam airframes are joined with foam-safe glue.' });
  if (b.motor && (multi || vt)) {
    add({ id: 'tl', slot: 'motor', text: 'Threadlock the motor screws', tool: 'threadlock', opt: true, hint: 'Blue threadlocker goes on the screws before they go in.' });
    add({ id: 'motors', slot: 'motor', text: `Mount ${f.arms} × ${b.motor.name} on the arms`, tool: b.motor.screw, hint: b.motor.screw === 'hex15' ? 'Micro motors take M2 screws — 1.5 mm hex.' : b.motor.screw === 'hex20' ? 'M3 button heads — 2.0 mm hex.' : 'Large motors take M3 cap screws — 2.5 mm hex.', fit: 'mount' });
  }
  if (plane && (b.motor2 || (!vt && b.motor))) add({ id: 'pusher', slot: vt ? 'motor2' : 'motor', text: `Screw the ${(vt ? b.motor2 : b.motor).name} to the firewall`, tool: 'phillips', hint: 'Plane motor X-mounts use Phillips wood screws into the firewall.' });
  if (plane && b.servo) {
    add({ id: 'servos', slot: 'servo', text: `Glue in ${f.servos} × ${b.servo.name} servos`, tool: 'glue', hint: 'Servos are hot-glued into their foam pockets.' });
    add({ id: 'links', slot: 'servo', text: 'Bend Z-bends and connect the control rods', tool: 'pliers', hint: 'Control rods need a Z-bend — pliers.' });
  }
  if (b.esc) {
    const single = b.esc.stack === 'arm' || plane;
    add({ id: 'esc', slot: 'esc', text: single ? `Zip-tie ${plane ? (vt ? 5 : 1) : f.arms} × ${b.esc.name.replace(' ESCs', '')} ESC${plane && !vt ? '' : 's'} in place` : `Mount the ${b.esc.name} on the stack`, tool: single ? 'zipties' : b.esc.screw, hint: single ? 'Single ESCs are zip-tied to the arms / fuselage.' : b.esc.stack === '20x20' ? '20×20 stacks use M2 — 1.5 mm hex.' : '30.5 stacks use M3 — 2.0 mm hex.', fit: 'stack' });
    add({ id: 'solder_m', slot: 'esc', text: 'Solder the motor wires to the ESC pads', tool: 'iron', skill: true, hint: 'Motor wires are soldered.' });
    add({ id: 'solder_b', slot: 'battery', text: 'Solder the XT60 battery lead and low-ESR capacitor', tool: 'iron', skill: true, hint: 'The battery lead is soldered to the main pads.' });
  }
  if (b.fc && !b.fc.none) add({ id: 'fc', slot: 'fc', text: `Mount the ${b.fc.name.split(' (')[0]} on soft-mount grommets`, tool: b.fc.screw, hint: b.fc.screw === 'strap' ? 'Wing FCs sit on Velcro.' : b.fc.screw === 'hex15' ? '20×20 boards use M2 — 1.5 mm hex.' : '30.5 / autopilot boards use M3 — 2.0 mm hex.', fit: 'stack' });
  if (b.rx) add({ id: 'rx', slot: 'rx', text: `Solder the ${b.rx.name} to the ${b.fc && !b.fc.none ? 'flight controller UART' : 'ESC / servo leads'}`, tool: 'iron', skill: true, hint: 'Receivers are soldered to a UART (5 V, GND, TX, RX).' });
  if (b.antenna) add({ id: 'ant', slot: 'antenna', text: `Route the ${b.antenna.name} away from carbon and zip-tie it`, tool: 'zipties', hint: 'Antennas are held with zip ties, clear of the carbon.' });
  if (b.camera && b.camera.id !== 'c_none') {
    const fpvcam = b.camera.fpv;
    add({ id: 'cam', slot: 'camera', text: fpvcam ? 'Mount the FPV camera and solder the VTX' : b.camera.id === 'c_action' ? 'Clip the action camera onto its mount' : 'Bolt on the gimbal camera', tool: fpvcam ? 'iron' : b.camera.id === 'c_action' ? 'hands' : 'hex20', skill: fpvcam, hint: fpvcam ? 'The VTX is soldered to the FC.' : b.camera.id === 'c_action' ? 'Action cameras clip on by hand.' : 'Gimbal plate: M3 — 2.0 mm hex.' });
  }
  if (b.gps && b.gps.id !== 'g_none') add({ id: 'gps', slot: 'gps', text: 'Plug in the GPS module and mount it on the mast', tool: 'hands', hint: 'GPS uses a JST-GH plug — by hand.' });
  if (b.payload && b.payload.id !== 'pl_0') add({ id: 'payload', slot: 'payload', text: `Hang the ${b.payload.name.toLowerCase()} under the centre of mass`, tool: 'hands', hint: 'The payload clips onto the release mount.' });
  add({ id: 'smoke', slot: 'battery', text: 'First power-up through the smoke stopper', tool: 'smoke', opt: true, hint: 'The smoke stopper sits between the battery and the XT60.' });
  if (b.prop && (multi || vt)) add({ id: 'props', slot: 'prop', text: `Fit ${f.arms} × ${b.prop.name} props (check spin direction)`, tool: b.prop.d <= 3.5 ? 'hex15' : 'propwrench', hint: b.prop.d <= 3.5 ? 'Small props are held by M2 screws — 1.5 mm hex.' : 'Prop nuts — prop wrench.' });
  const pp = vt ? b.prop2 : (type === 'wing' ? b.prop : null);
  if (pp) add({ id: 'pprop', slot: vt ? 'prop2' : 'prop', text: `Fit the ${pp.name} ${f.tractor === false || vt ? 'pusher' : ''} prop`, tool: 'propwrench', hint: 'Prop adapters use a nut — prop wrench.' });
  add({ id: 'battery', slot: 'battery', text: 'Strap the battery in', tool: 'strap', hint: 'Batteries ride on a strap / Velcro.' });
  return S;
}
