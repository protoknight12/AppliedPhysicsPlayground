// Drone Workshop — hands-on assembly. A build step becomes a list of physical actions:
//   place  : drag a part out of the exploded layout onto its ghost; it snaps when it lines up
//   fasten : put the right tool on a screw / pad / tie point and hold it there (screws spin down, solder flows)
//   wire   : drag a motor or battery wire end onto its pad
//   rail   : slide the battery along its strap rail — where you drop it sets the centre of gravity
// Tools hang on the pegboard on a pivot at their working tip, so a driver sits square on a screw head and turns
// about its own axis, and the iron touches the pad at a natural angle.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const MAT_Y = 0.003;                                    // cutting-mat surface
const DRIVERS = new Set(['hex15', 'hex20', 'hex25', 'phillips']);
const FX = { hex15: 'screw', hex20: 'screw', hex25: 'screw', phillips: 'screw', propwrench: 'nut', iron: 'solder', zipties: 'zip', strap: 'strap', glue: 'glue', pliers: 'bend', threadlock: 'dab', smoke: 'plug' };
const DUR = { screw: 0.55, nut: 0.6, solder: 0.95, zip: 0.5, strap: 0.6, glue: 0.55, bend: 0.5, dab: 0.35, plug: 0.9 };

// ---------------------------------------------------------------- shared little meshes
const M = {
  steel: new THREE.MeshStandardMaterial({ color: 0x2c3036, metalness: 0.9, roughness: 0.35 }),
  sock: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.8 }),
  nut: new THREE.MeshStandardMaterial({ color: 0xb9bec4, metalness: 1, roughness: 0.25 }),
  solder: new THREE.MeshStandardMaterial({ color: 0xd6d9dc, metalness: 1, roughness: 0.18 }),
  cold: new THREE.MeshStandardMaterial({ color: 0x77726a, metalness: 0.3, roughness: 0.9 }),
  zip: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.55 }),
  glue: new THREE.MeshStandardMaterial({ color: 0xf2f2ea, roughness: 0.25, transparent: true, opacity: 0.8 }),
  dab: new THREE.MeshStandardMaterial({ color: 0x2f6fd6, roughness: 0.3 }),
  bend: new THREE.MeshStandardMaterial({ color: 0xff9f43, roughness: 0.5 }),
  marker: new THREE.MeshBasicMaterial({ color: 0x2fd0c0, transparent: true, opacity: 0.9, depthTest: false }),
  markerDim: new THREE.MeshBasicMaterial({ color: 0x2fd0c0, transparent: true, opacity: 0.35, depthTest: false }),
  pick: new THREE.MeshBasicMaterial({ visible: false }),
  handle: new THREE.MeshBasicMaterial({ color: 0xffc857, depthTest: false, transparent: true }),
  ghost: new THREE.MeshBasicMaterial({ color: 0x7cd8ff, transparent: true, opacity: 0.45, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }),
  ghostEdge: new THREE.LineBasicMaterial({ color: 0xbff0ff, transparent: true, opacity: 0.9, depthTest: false }),
  ghostOkEdge: new THREE.LineBasicMaterial({ color: 0xb4ffd2, depthTest: false }),
  ghostOk: new THREE.MeshBasicMaterial({ color: 0x5be39a, transparent: true, opacity: 0.6, depthWrite: false, depthTest: false }),
  wire: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.55 }),
};
const G = {
  head: new THREE.CylinderGeometry(0.0027, 0.0027, 0.0018, 16).translate(0, 0.0009, 0),
  sock: new THREE.CylinderGeometry(0.0012, 0.0012, 0.0004, 6).translate(0, 0.0019, 0),
  shaft: new THREE.CylinderGeometry(0.0014, 0.0014, 0.008, 10).translate(0, -0.004, 0),
  nut: new THREE.CylinderGeometry(0.0042, 0.0042, 0.004, 6).translate(0, 0.002, 0),
  blob: new THREE.SphereGeometry(0.0021, 12, 8).scale(1, 0.6, 1),
  zip: new THREE.TorusGeometry(0.0065, 0.0007, 6, 24).rotateX(Math.PI / 2),
  glue: new THREE.SphereGeometry(0.004, 12, 8).scale(1.4, 0.35, 1),
  dab: new THREE.SphereGeometry(0.0016, 8, 6).scale(1, 0.5, 1),
  bend: new THREE.TorusGeometry(0.002, 0.0006, 6, 12),
  ring: new THREE.TorusGeometry(0.0042, 0.0008, 6, 28).rotateX(Math.PI / 2),
  pick: new THREE.SphereGeometry(0.011, 8, 6),
  handle: new THREE.SphereGeometry(0.0032, 12, 8),
};
const align = (dir) => new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());

// A fastener's mesh: what you see sinking in while the tool works, and what stays on the finished drone.
export function fastenerMesh(fx, quality = 'good', scale = 1) {
  const g = new THREE.Group();
  if (fx === 'screw') { g.add(new THREE.Mesh(G.head, M.steel), new THREE.Mesh(G.sock, M.sock), new THREE.Mesh(G.shaft, M.steel)); }
  else if (fx === 'nut') g.add(new THREE.Mesh(G.nut, M.nut));
  else if (fx === 'solder') { const b = new THREE.Mesh(G.blob, quality === 'cold' ? M.cold : M.solder); if (quality === 'bridge') b.scale.set(2.2, 1.2, 1.1); g.add(b); }
  else if (fx === 'zip') { g.add(new THREE.Mesh(G.zip, M.zip)); const h = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.002, 0.003), M.zip); h.position.set(0.0065, 0, 0); g.add(h); }
  else if (fx === 'glue') g.add(new THREE.Mesh(G.glue, M.glue));
  else if (fx === 'dab') g.add(new THREE.Mesh(G.dab, M.dab));
  else if (fx === 'bend') g.add(new THREE.Mesh(G.bend, M.bend));
  g.scale.setScalar(scale);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ---------------------------------------------------------------- planning a step
// pieces: assembly pieces of this step, each with .world {pos, quat, scale} (its installed pose).
// ctx: { st, type, B, anchors, root, frameRadius, fScale }
export function planStep(st, pieces, ctx) {
  const acts = [], items = [];
  const tool = st.tool, fx = FX[tool];
  const scr = ctx.fScale || 1;
  const fastenTool = t => (t || tool);
  const item = (obj, target, extra = {}) => { const it = { obj, target, placed: false, ...extra }; items.push(it); return it; };
  const bboxAt = (obj, w) => { const p = obj.position.clone(), q = obj.quaternion.clone(), s = obj.scale.clone(); obj.position.copy(w.pos); obj.quaternion.copy(w.quat); obj.scale.copy(w.scale); obj.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(obj); obj.position.copy(p); obj.quaternion.copy(q); obj.scale.copy(s); obj.updateMatrixWorld(true); return b; };
  const topPts = (b, n) => {
    const c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
    if (n === 1) return [new THREE.Vector3(c.x, b.max.y, c.z)];
    if (n === 2) return [new THREE.Vector3(c.x - sz.x * 0.3, b.max.y, c.z - sz.z * 0.3), new THREE.Vector3(c.x + sz.x * 0.3, b.max.y, c.z + sz.z * 0.3)];
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => new THREE.Vector3(c.x + i * sz.x * 0.36, b.max.y, c.z + j * sz.z * 0.36));
  };
  const fasten = (t, pos, dir, label, it, extra = {}) => acts.push({ k: 'fasten', tool: t, fx: FX[t] || 'screw', pos, dir: dir.clone().normalize(), label, item: it, prog: 0, done: false, ...extra });
  const W = (p, local) => p.clone().applyMatrix4(ctx.root.matrixWorld);
  const Wd = d => d.clone().transformDirection(ctx.root.matrixWorld);
  const id = st.id;

  if (id === 'frame') {
    const fr = pieces.find(p => p.obj.userData.frame);
    const kit = ctx.anchors.kit || [];
    if (fr && kit.length) {
      const base = new THREE.Matrix4().compose(fr.world.pos, fr.world.quat, fr.world.scale);
      for (const k of kit) {
        const ch = fr.obj.getObjectByName(k.node); if (!ch) continue;
        ch.updateMatrix();
        const m = base.clone().multiply(ch.matrix), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scale = new THREE.Vector3(); m.decompose(pos, quat, scale);
        const it = item(ch, { pos, quat, scale }, { kind: k.node.replace(/\d+$/, ''), label: k.label, kit: true });
        acts.push({ k: 'place', item: it, label: `Place the ${k.label}` });
        const t = k.tool === 'hands' ? null : fastenTool(k.tool);
        if (t && k.screws) for (const s of k.screws) fasten(t, W(new THREE.Vector3(...s)), Wd(new THREE.Vector3(...(k.dir || [0, 1, 0]))), `${t === 'glue' ? 'Glue' : 'Screw down'} the ${k.label}`, it, { scale: scr });
      }
      return { acts, items, split: fr };
    }
    // no kit: fall through to a single placement
  }
  if (id === 'tl') {
    const mounts = (ctx.anchors.motors || []).map(a => W(new THREE.Vector3(...a)));
    const L = ctx.anchors.lift ? ctx.anchors.lift.map(a => W(new THREE.Vector3(...a))) : [];
    for (const p of (mounts.length ? mounts : L)) fasten('threadlock', p.clone().add(new THREE.Vector3(0, 0.002, 0)), UP, 'Dab threadlocker on the motor screws', null);
    return { acts, items };
  }
  if (id === 'smoke') {
    const x = ctx.xt60 || ctx.root.position.clone().add(new THREE.Vector3(0, 0.04, 0));
    fasten('smoke', x, UP, 'Plug the smoke stopper between battery and XT60', null);
    return { acts, items };
  }
  if (id === 'links') {
    for (const p of pieces) {
      const pts = p.obj.userData.pts; if (!pts) continue;
      p.obj.visible = false;
      fasten('pliers', W(pts[0]), UP, 'Z-bend the control rod onto the servo arm', null, { reveal: p.obj });
    }
    return { acts, items };
  }
  const wires = pieces.filter(p => p.obj.userData.kind === 'wire');
  const blobs = pieces.filter(p => p.obj.userData.kind === 'blob');
  blobs.forEach(p => p.obj.visible = false);
  for (const p of wires) {
    const pts = p.obj.userData.pts;
    const it = item(p.obj, p.world, { kind: 'wire', wire: true });
    const a = W(pts[0]), b = W(pts[pts.length - 1]);
    acts.push({ k: 'wire', item: it, a, b, pts: pts.map(W), label: 'Drag the wire to its pad' });
    if (tool === 'iron') fasten('iron', b.clone(), UP, 'Solder the joint', it);
  }
  const solid = pieces.filter(p => !['wire', 'blob'].includes(p.obj.userData.kind));
  for (const p of solid) {
    const kind = p.obj.userData.kind || (id === 'battery' ? 'battery' : 'part');
    if (kind === 'standoff') { p.preinstalled = true; continue; }
    if (kind === 'strap') { p.obj.visible = false; acts.push({ k: 'reveal', obj: p.obj }); continue; }
    const it = item(p.obj, p.world, { kind, piece: p, spin: p.spin, slot: p.slot });
    if (p.rail) { acts.push({ k: 'rail', item: it, a: W(p.rail.a), b: W(p.rail.b), label: 'Slide the battery onto its strap — where it sits moves the CG' }); }
    else acts.push({ k: 'place', item: it, label: `Place the ${kind === 'motor' ? 'motor' : kind.startsWith('prop') ? 'prop' : 'part'}` });
    const b = bboxAt(p.obj, p.world);
    if (kind === 'motor') {
      const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(p.world.quat), c = p.world.pos.clone();
      // screw heads sit on the mount at the motor's base, just outside the bell
      const bc = b.getCenter(new THREE.Vector3()), bh = b.getSize(new THREE.Vector3());
      c.copy(bc).sub(dir.clone().multiplyScalar(Math.abs(bh.dot(dir)) / 2));
      const r = Math.max(bh.x, bh.y, bh.z) * 0.5 * 0.9 + 0.0015;
      const side = Math.abs(dir.y) > 0.7 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const u = side.clone().cross(dir).normalize(), w = dir.clone().cross(u).normalize();
      const n = id === 'pusher' ? 4 : 4;
      for (let i = 0; i < n; i++) { const a = Math.PI / 4 + i * Math.PI / 2; fasten(fastenTool(), c.clone().add(u.clone().multiplyScalar(Math.cos(a) * r)).add(w.clone().multiplyScalar(Math.sin(a) * r)), dir, 'Drive the motor screws', it, { scale: tool === 'hex15' ? 0.7 : 1 }); }
    } else if (kind === 'prop2' || kind === 'prop3') {
      const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(p.world.quat);
      const hub = p.world.pos.clone().add(dir.clone().multiplyScalar(0.004));
      fasten(fastenTool(), hub, dir, tool === 'propwrench' ? 'Tighten the prop nut' : 'Screw the prop down', it, { scale: tool === 'hex15' ? 0.7 : 1 });
    } else if (tool === 'hands') {
      // clips / plugs in by hand: placing it is the whole job
    } else if (id === 'battery') {
      fasten('strap', new THREE.Vector3().copy(b.getCenter(_v)).setY(b.max.y), UP, 'Cinch the battery strap', it);
    } else {
      const n = fx === 'screw' ? (kind.startsWith('fc') || kind.startsWith('esc2') || kind.startsWith('esc3') ? 4 : kind.startsWith('cam') ? 2 : 2) : 1;
      for (const pt of topPts(b, n)) fasten(fastenTool(), pt, UP, fx === 'screw' ? 'Screw it down' : fx === 'solder' ? 'Solder the pads' : fx === 'zip' ? 'Zip-tie it' : fx === 'glue' ? 'Glue it in' : 'Fix it in place', it, { scale: tool === 'hex15' ? 0.7 : 1 });
    }
  }
  return { acts, items };
}

// Exploded layout. Parts that go on near the edge (motors, props, arms' ends) lie just outside the drone next to
// where they go; parts for the middle (plates, boards, batteries) are laid out in neat columns either side, in the
// order you'll need them, each turned so it takes the least room.
export function layout(items, centre, radius, back = radius) {
  const meas = (o, quat) => {
    const p0 = o.position.clone(), q0 = o.quaternion.clone(), par = o.parent;
    if (par) par.remove(o);
    o.position.set(0, 0, 0); o.quaternion.copy(quat); o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o, true);         // precise: a diagonal arm's loose box never shrinks
    o.position.copy(p0); o.quaternion.copy(q0); if (par) par.add(o);
    return b;
  };
  const queue = [];
  // pick the yaw that makes the part shortest front-to-back
  const pushCol = (it, o, t) => {
    let best = null;
    for (let yi = 0; yi < 12; yi++) { const yaw = yi * Math.PI / 12;
      const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(t.quat), b = meas(o, q), sz = b.getSize(new THREE.Vector3());
      if (!best || sz.z < best.sz.z - 1e-4) best = { q, b, sz };
    }
    queue.push({ it, ...best });
  };
  for (const it of items) {
    if (it.wire) { it.tray = null; continue; }
    const o = it.obj, t = it.target, s0 = o.scale.clone();
    o.scale.copy(t.scale);
    const d = new THREE.Vector3(t.pos.x - centre.x, 0, t.pos.z - centre.z), dist = d.length();
    if (dist > radius * 0.6 && it.kind !== 'battery' && !it.kit) {
      const b = meas(o, t.quat), sz = b.getSize(new THREE.Vector3()), r = Math.hypot(sz.x, sz.z) / 2;
      const pos = new THREE.Vector3(t.pos.x, 0, t.pos.z).add(d.normalize().multiplyScalar(Math.max(0, radius - dist) + r + 0.03));
      pos.y = MAT_Y - b.min.y;
      if (pos.z + r > centre.z + back) { pushCol(it, o, t); o.scale.copy(s0); continue; }   // would hide under the step card
      it.tray = { pos, quat: t.quat.clone(), scale: t.scale.clone() };
    } else {
      pushCol(it, o, t);
    }
    o.scale.copy(s0);
  }
  // tidy rows on the mat just behind the work, centred left-to-right (the front edge sits under the step card)
  const all = queue;
  const W = Math.min(1.1, Math.max(0.4, radius * 2.8)), GAP = 0.016;
  const rows = [[]]; let w = 0;
  for (const c of all) { if (rows[rows.length - 1].length && w + c.sz.x > W) { rows.push([]); w = 0; } rows[rows.length - 1].push(c); w += c.sz.x + GAP; }
  let zFront = centre.z - back - 0.02;
  for (const row of rows) {
    const total = row.reduce((s2, c) => s2 + c.sz.x + GAP, -GAP), depth = Math.max(0, ...row.map(c => c.sz.z));
    let x = centre.x - total / 2;
    for (const c of row) {
      const pos = new THREE.Vector3(x - c.b.min.x, MAT_Y - c.b.min.y, zFront - depth / 2 - (c.b.min.z + c.b.max.z) / 2);
      x += c.sz.x + GAP;
      c.it.tray = { pos, quat: c.q, scale: c.it.target.scale.clone() };
    }
    zFront -= depth + GAP;
  }
}

// ---------------------------------------------------------------- the interactive session
export class Workbench {
  constructor(ctx) {
    this.ctx = ctx;            // { scene, camera, sfx, toast, getTool, wrong(have, need), done(quality, extra), skill(), meter(show, v), puff(pos), propRev(slotKey, rev), setBatPos(v), focus(pos) }
    this.tools = {};
    this.s = null; this.drag = null; this.drive = null; this.hover = null; this.markers = []; this.tmp = [];
    this.pointer = new THREE.Vector2(); this.ray = new THREE.Raycaster(); this.mouseHit = null;
  }
  // -------------------------------------------------- tools on a tip pivot
  initTools(toolObjs) {
    for (const [id, T] of Object.entries(toolObjs)) {
      const o = T.obj, par = o.parent;
      const home = new THREE.Matrix4().compose(o.position, o.quaternion, o.scale);
      // tool geometry bounds in its own frame
      o.position.set(0, 0, 0); o.quaternion.identity(); o.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3());
      let tip, body;
      if (id === 'propwrench') { tip = new THREE.Vector3(c.x, c.y, b.max.z); body = new THREE.Vector3(0, 0, -1); }
      else { tip = new THREE.Vector3(DRIVERS.has(id) || id === 'iron' ? 0 : c.x, c.y, b.min.z); body = new THREE.Vector3(0, 0, 1); }
      const pivot = new THREE.Object3D(); pivot.name = 'tool-' + id;
      const q0 = new THREE.Quaternion().setFromUnitVectors(body, UP);
      o.quaternion.copy(q0); o.position.copy(tip).applyQuaternion(q0).negate();
      pivot.add(o);
      o.updateMatrix();
      const ph = home.clone().multiply(o.matrix.clone().invert());
      const hp = new THREE.Vector3(), hq = new THREE.Quaternion(), hs = new THREE.Vector3(); ph.decompose(hp, hq, hs);
      pivot.position.copy(hp); pivot.quaternion.copy(hq);
      par.add(pivot);
      pivot.traverse(m => { m.userData.tool = id; });
      this.tools[id] = { pivot, obj: o, home: { pos: hp.clone(), quat: hq.clone() }, spin: 0, driver: DRIVERS.has(id) || id === 'propwrench' };
    }
  }
  toolPick(obj) { let o = obj; while (o && !o.userData.tool) o = o.parent; return o ? o.userData.tool : null; }

  // -------------------------------------------------- session lifecycle
  begin(st, plan, extra = {}) {
    this.end();
    this.s = { st, ...plan, i: 0, quality: 'good', extra };
    for (const it of plan.items) {
      this.ctx.scene.add(it.obj);
      const P = it.wire || !it.tray ? it.target : it.tray;
      it.obj.position.copy(P.pos); it.obj.quaternion.copy(P.quat); it.obj.scale.copy(P.scale);
      if (it.wire) it.obj.visible = false;
      it.obj.traverse(m => { Object.defineProperty(m.userData, 'wbItem', { value: it, enumerable: false, configurable: true, writable: true }); });
    }
    if (plan.split) plan.split.obj.parent && plan.split.obj.parent.remove(plan.split.obj);
    this.advance(true);
  }
  end() {
    // loose and kit parts of this step leave the scene; the next rebuild puts the finished drone back
    if (this.s) for (const it of this.s.items) it.obj.parent && it.obj.parent.remove(it.obj);
    this.clearMarkers();
    for (const o of this.tmp) o.parent && o.parent.remove(o);
    this.tmp = [];
    if (this.ghost) { this.ghost.parent && this.ghost.parent.remove(this.ghost); this.ghost.traverse(o => o.isLineSegments && o.geometry.dispose()); this.ghost = null; }
    this.autoT = null;
    if (this.dynWire) { this.dynWire.parent && this.dynWire.parent.remove(this.dynWire); this.dynWire = null; }
    this.s = null; this.drag = null; this.drive = null;
    this.ctx.meter(false);
  }
  get act() { return this.s && this.s.acts[this.s.i]; }
  get remaining() { return this.s ? this.s.acts.length - this.s.i : 0; }
  advance(first = false) {
    const s = this.s; if (!s) return;
    while (s.i < s.acts.length && (s.acts[s.i].done || s.acts[s.i].k === 'reveal')) { if (s.acts[s.i].k === 'reveal') { s.acts[s.i].obj.visible = true; s.acts[s.i].done = true; } s.i++; }
    this.clearMarkers();
    if (this.ghost) { this.ghost.parent && this.ghost.parent.remove(this.ghost); this.ghost.traverse(o => o.isLineSegments && o.geometry.dispose()); this.ghost = null; }
    if (s.i >= s.acts.length) { const q = s.quality, ex = s.extra; this.end(); this.ctx.done(q, ex); return; }
    const a = this.act;
    if (a.k === 'place' || a.k === 'rail') this.makeGhost(a);
    if (a.k === 'fasten') this.makeMarkers();
    if (a.k === 'wire') this.makeHandle(a);
    this.ctx.focus(this.focusPos(a));
    if (!first) this.ctx.changed && this.ctx.changed();
  }
  actPos(a) { return a.k === 'fasten' ? a.pos : a.k === 'wire' ? a.a.clone().lerp(a.b, 0.5) : a.item.target.pos; }
  // the camera looks between where a loose part lies and where it goes, so both stay in view
  focusPos(a) { return (a.k === 'place' || a.k === 'rail') && !a.item.placed && a.item.tray ? a.item.target.pos.clone().lerp(a.item.tray.pos, 0.5) : this.actPos(a); }
  label() { const a = this.act; if (!a) return ''; const n = this.s.acts.filter(x => x.k !== 'reveal').length, d = this.s.acts.filter(x => x.done && x.k !== 'reveal').length; return { text: a.label, tool: a.k === 'fasten' ? a.tool : null, k: a.k, n, d }; }

  makeGhost(a) {
    const g = a.item.obj.clone(true);
    const edges = [];
    g.traverse(o => { o.userData = {}; if (o.isMesh) { o.material = M.ghost; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 4; edges.push(o); } });
    for (const o of edges) { const l = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 30), M.ghostEdge); l.renderOrder = 5; l.userData.edge = true; o.add(l); }
    g.position.copy(a.item.target.pos); g.quaternion.copy(a.item.target.quat); g.scale.copy(a.item.target.scale);
    this.ghost = g; this.ctx.scene.add(g);
    if (a.k === 'rail') {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a.a, a.b]), new THREE.LineDashedMaterial({ color: 0xffc857, dashSize: 0.008, gapSize: 0.006, depthTest: false }));
      line.computeLineDistances(); line.renderOrder = 5; this.ctx.scene.add(line); this.markers.push(line);
    }
  }
  makeMarkers() {
    const a = this.act, s = this.s;
    const group = [];
    for (let j = s.i; j < s.acts.length; j++) { const x = s.acts[j]; if (x.k !== 'fasten' || x.tool !== a.tool || x.item !== a.item) break; group.push(x); }
    for (const f of group) {
      if (f.done) continue;
      const m = new THREE.Group();
      const ring = new THREE.Mesh(G.ring, f === a ? M.marker : M.markerDim); ring.renderOrder = 5;
      const pick = new THREE.Mesh(G.pick, M.pick);
      m.add(ring, pick); m.position.copy(f.pos).add(f.dir.clone().multiplyScalar(0.0006)); m.quaternion.copy(align(f.dir));
      m.userData.fasten = f; pick.userData.fasten = f; ring.userData.fasten = f;
      this.ctx.scene.add(m); this.markers.push(m);
      if (!f.mesh && f.fx !== 'plug') { f.mesh = fastenerMesh(f.fx, 'good', f.scale || 1); f.mesh.visible = false; f.mesh.position.copy(f.pos); f.mesh.quaternion.copy(align(f.dir)); this.ctx.scene.add(f.mesh); this.tmp.push(f.mesh); }
    }
  }
  makeHandle(a) {
    const h = new THREE.Mesh(G.handle, M.handle); h.renderOrder = 6; h.position.copy(a.a);
    const pick = new THREE.Mesh(G.pick, M.pick); h.add(pick);
    h.userData.wireHandle = a; pick.userData.wireHandle = a;
    this.ctx.scene.add(h); this.markers.push(h);
    const pad = new THREE.Mesh(G.ring, M.marker); pad.position.copy(a.b); pad.renderOrder = 5; this.ctx.scene.add(pad); this.markers.push(pad);
  }
  clearMarkers() { for (const m of this.markers) m.parent && m.parent.remove(m); this.markers = []; }

  // -------------------------------------------------- pointer
  setRay(e, camera) { this.pointer.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1); this.ray.setFromCamera(this.pointer, camera); }
  planeHit(y) { const r = this.ray.ray; if (Math.abs(r.direction.y) < 1e-4) return null; const t = (y - r.origin.y) / r.direction.y; return t > 0 ? r.origin.clone().add(r.direction.clone().multiplyScalar(t)) : null; }
  pointerDown(e, camera) {
    if (!this.s) return false;
    this.setRay(e, camera);
    const a = this.act; if (!a) return false;
    // fasteners
    if (a.k === 'fasten') {
      const hits = this.ray.intersectObjects(this.markers, true);
      let f = hits.length ? hits[0].object.userData.fasten : null;
      if (!f && a.item) { const h2 = this.ray.intersectObject(a.item.obj, true)[0]; if (h2) f = this.nearestFasten(h2.point); }
      if (!f) return false;
      const tool = this.ctx.getTool();
      if (!tool) { this.ctx.toast(`Pick up the ${this.ctx.toolName(a.tool)} first — click it on the pegboard or press its key.`, 'warn'); return true; }
      if (tool !== f.tool) { this.ctx.wrong(tool, f.tool); return true; }
      this.drive = { f, held: true }; return true;
    }
    if (a.k === 'wire') {
      const hits = this.ray.intersectObjects(this.markers, true);
      if (hits.length && hits[0].object.userData.wireHandle) { this.drag = { wire: a }; this.ctx.sfx('snap'); return true; }
      return false;
    }
    // place / rail: grab a loose part
    const loose = this.s.items.filter(it => !it.placed && !it.wire);
    const owner = o => { while (o && !o.userData.wbItem) o = o.parent; return o && o.userData.wbItem; };
    const hits = this.ray.intersectObjects(loose.map(it => it.obj), true).map(h => owner(h.object)).filter(Boolean);
    const ok = x => x === a.item || this.equivalent(x, a.item);
    // prefer the part that is wanted now when parts overlap; forgive a near miss on thin or gappy parts
    let it = hits.find(ok) || this.nearestOnScreen(loose.filter(ok), e, camera, 40) || hits[0] || this.nearestOnScreen(loose, e, camera, 36);
    if (!it) return false;
    if (it !== a.item && !this.equivalent(it, a.item)) { this.ctx.toast(`Not yet — first the ${a.item.label || this.niceKind(a.item.kind)} (glowing ghost).`, 'warn'); this.ctx.sfx('bad'); return true; }
    // keep the grab point under the cursor, so lining the part up by eye with its ghost lines up its origin too
    const p0 = this.planeHit(it.obj.position.y), off = p0 ? it.obj.position.clone().sub(p0).setY(0) : new THREE.Vector3();
    it.back = 0; this.drag = { it, a, off }; this.ctx.sfx('snap');
    return true;
  }
  nearestOnScreen(list, e, camera, px) {
    let best = null, bd = px * px; const v = new THREE.Vector3(), bx = new THREE.Box3();
    for (const it of list) {
      bx.setFromObject(it.obj).getCenter(v).project(camera);
      const dx = (v.x + 1) / 2 * innerWidth - e.clientX, dy = (1 - v.y) / 2 * innerHeight - e.clientY, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  equivalent(x, y) { if (!x || !y || x.placed) return false; if (x === y) return true; if (x.kit || y.kit) return false; return x.kind === y.kind; }
  niceKind(k) { return ({ motor: 'motor', prop2: 'prop', prop3: 'prop', battery: 'battery' })[k] || 'part'; }
  nearestFasten(p) { const s = this.s; let best = null, bd = 1e9; for (const f of s.acts) if (f.k === 'fasten' && !f.done && f.item === this.act.item && f.tool === this.act.tool) { const d = f.pos.distanceTo(p); if (d < bd) { bd = d; best = f; } } return best; }
  pointerMove(e, camera) {
    this.setRay(e, camera);
    if (!this.s) return;
    if (this.drag) {
      if (this.drag.wire) {
        const w = this.drag.wire, p = this.planeHit(w.b.y) || w.b.clone();
        const near = p.distanceTo(w.b) < 0.016; this.drag.near = near;
        const end = near ? w.b : p, mid = w.a.clone().lerp(end, 0.5); mid.y = Math.max(w.a.y, end.y) + 0.006;
        const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([w.a, mid, end]), 16, 0.0009, 6, false);
        if (!this.dynWire) { this.dynWire = new THREE.Mesh(geo, M.wire); this.ctx.scene.add(this.dynWire); } else { this.dynWire.geometry.dispose(); this.dynWire.geometry = geo; }
        return;
      }
      const { it, a } = this.drag, t = a.item.target;
      let p = this.planeHit(t.pos.y + 0.0); if (!p) return;
      if (this.drag.off) p.add(this.drag.off);
      let goal = p, near = false;
      if (a.k === 'rail') {
        const ab = a.b.clone().sub(a.a), u = clamp(p.clone().sub(a.a).dot(ab) / ab.lengthSq(), 0, 1), on = a.a.clone().add(ab.multiplyScalar(u));
        near = on.distanceTo(p) < 0.05; if (near) { goal = on; this.drag.u = u; }
      } else {
        const R = Math.max(0.022, this.radius(it) * 0.4);
        near = Math.hypot(p.x - t.pos.x, p.z - t.pos.z) < R;
        if (near) goal = t.pos;
      }
      this.drag.near = near;
      it.obj.position.lerp(_v.copy(goal).add(_v2.set(0, near ? 0 : 0.012, 0)), 0.6);
      it.obj.quaternion.slerp(t.quat, 0.5);
      if (this.ghost) this.ghost.traverse(o => { if (o.isMesh) o.material = near ? M.ghostOk : M.ghost; else if (o.isLineSegments) o.material = near ? M.ghostOkEdge : M.ghostEdge; });
      return;
    }
    // tool hover: follow the pointer over the work
    const tool = this.ctx.getTool();
    if (tool && !this.drive) {
      const cand = [...this.markers, ...this.s.items.map(i => i.obj)];
      const h = this.ray.intersectObjects(cand, true)[0];
      this.mouseHit = h ? h.point.clone() : this.planeHit(0.02);
      this.hoverF = h && h.object.userData.fasten && !h.object.userData.fasten.done ? h.object.userData.fasten : null;
    }
  }
  pointerUp() {
    if (this.drive) { this.drive.held = false; if (this.drive.f.fx === 'solder' && this.ctx.skill() && this.drive.f.prog > 0) this.finishSolder(this.drive.f); this.drive = null; }
    if (!this.drag) return;
    const d = this.drag; this.drag = null;
    if (d.wire) {
      if (this.dynWire) { this.dynWire.parent.remove(this.dynWire); this.dynWire = null; }
      if (d.near) { d.wire.item.obj.visible = true; d.wire.item.placed = true; d.wire.done = true; this.ctx.sfx('snap'); this.s.i++; this.advance(); }
      return;
    }
    const { it, a } = d;
    if (d.near) {
      if (it !== a.item) this.swap(it, a);
      it.obj.position.copy(a.item.target.pos); it.obj.quaternion.copy(a.item.target.quat);
      if (a.k === 'rail' && d.u != null) { const v = 1 - 2 * d.u; this.ctx.setBatPos(v); a.item.target.pos.copy(a.a.clone().lerp(a.b, d.u)); it.obj.position.copy(a.item.target.pos); this.relocateFasteners(a.item, a.item.target.pos); }
      it.placed = true; a.done = true; this.placed(it); this.ctx.sfx('click'); this.ctx.puff(it.obj.position.clone(), 4, 0xbfc6cc);
      this.s.i++; this.advance();
    } else {
      // missed: it slides back to its spot on the mat, so nothing gets lost under the panels
      if (it.tray) { it.back = 1; } else it.obj.position.y = MAT_Y;
    }
  }
  // The part you grabbed takes the slot; the one that was assigned there takes your part's spot in the layout.
  swap(it, a) {
    const other = a.item, t = other.target, t2 = it.target;
    it.target = { ...t, scale: it.obj.scale.clone() }; other.target = { ...t2, scale: other.obj.scale.clone() };
    for (const x of this.s.acts) if (x.item === other) x.item = it; else if (x.item === it) x.item = other;
  }
  placed(it) {
    // a prop of the other hand still fits the shaft; it just pushes air the wrong way
    if (it.kind && it.kind.startsWith('prop') && it.target.need != null) this.ctx.propRev(`${this.s.st.id}:${it.target.slot}`, Math.sign(it.obj.scale.x) !== Math.sign(it.target.need));
  }
  relocateFasteners(item, pos) { for (const f of this.s.acts) if (f.k === 'fasten' && f.item === item) { f.pos.x = pos.x; f.pos.z = pos.z; } }
  radius(it) { const b = new THREE.Box3().setFromObject(it.obj), s = b.getSize(_v); return Math.hypot(s.x, s.z) / 2; }

  // -------------------------------------------------- keyboard: do the next action for me
  auto() {
    const a = this.act; if (!a || this.drag || this.autoT) return;
    if (a.k === 'place' || a.k === 'rail') { this.autoT = { a, t: 0, from: { pos: a.item.obj.position.clone(), quat: a.item.obj.quaternion.clone() } }; return; }
    if (a.k === 'wire') { a.item.obj.visible = true; a.item.placed = true; a.done = true; this.ctx.sfx('snap'); this.s.i++; this.advance(); return; }
    if (a.k === 'fasten') {
      const tool = this.ctx.getTool();
      if (!tool) { this.ctx.toast(`Pick up the ${this.ctx.toolName(a.tool)} first (key ${this.ctx.toolKey(a.tool)}).`, 'warn'); return; }
      if (tool !== a.tool) { this.ctx.wrong(tool, a.tool); return; }
      this.drive = { f: a, held: true, auto: true };
    }
  }
  finishSolder(f) {
    const p = f.prog, q = p < 0.45 ? 'cold' : p <= 0.72 ? 'good' : 'bridge';
    this.seat(f, q);
  }
  seat(f, quality = 'good') {
    f.done = true; f.prog = 1;
    if (f.mesh) { f.mesh.parent && f.mesh.parent.remove(f.mesh); }
    if (f.fx !== 'plug') { const m = fastenerMesh(f.fx, quality, f.scale || 1); m.position.copy(f.pos); m.quaternion.copy(align(f.dir)); this.ctx.scene.add(m); this.tmp.push(m); }
    if (f.reveal) f.reveal.visible = true;
    const rank = { good: 0, cold: 1, bridge: 2 };
    if (f.fx === 'solder' && rank[quality] > rank[this.s.quality]) this.s.quality = quality;
    if (f.fx === 'solder') { this.ctx.puff(f.pos.clone(), 3, 0xdddddd); if (quality === 'cold') this.ctx.toast('Dull, grainy joint — a cold joint. It may work… until it vibrates.', 'warn'); if (quality === 'bridge') this.ctx.toast('Too long on the pad: solder flowed across to the next one.', 'warn'); }
    this.ctx.sfx(f.fx === 'solder' ? 'solder' : f.fx === 'zip' ? 'zip' : f.fx === 'screw' || f.fx === 'nut' ? 'screw' : 'snap');
    this.ctx.meter(false);
    // next fastener in the same group (a power driver keeps going while you hold)
    const held = this.drive && this.drive.held, auto = this.drive && this.drive.auto;
    this.drive = null;
    this.advance();
    const n = this.act;
    if (n && n.k === 'fasten' && n.tool === f.tool && n.item === f.item && (held || auto) && (f.fx !== 'solder' || auto)) this.drive = { f: n, held: true, auto };
  }

  // -------------------------------------------------- per frame
  tick(dt, camera) {
    dt *= this.timeScale || 1;               // tests speed the bench up
    if (this.s) for (const it of this.s.items) if (it.back && !it.placed && it.tray && !(this.drag && this.drag.it === it)) {
      const k = 1 - Math.exp(-dt * 12); it.obj.position.lerp(it.tray.pos, k); it.obj.quaternion.slerp(it.tray.quat, k);
      if (it.obj.position.distanceTo(it.tray.pos) < 1e-4) { it.obj.position.copy(it.tray.pos); it.obj.quaternion.copy(it.tray.quat); it.back = 0; }
    }
    const T = this.tools, toolId = this.ctx.getTool();
    // auto placement animation
    if (this.autoT) {
      const A = this.autoT; A.t += dt; const k = clamp(A.t / 0.55, 0, 1), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      const it = A.a.item.obj; it.position.lerpVectors(A.from.pos, A.a.item.target.pos, e); it.position.y += Math.sin(Math.PI * e) * 0.06; it.quaternion.slerpQuaternions(A.from.quat, A.a.item.target.quat, e);
      if (k >= 1) { this.autoT = null; A.a.item.placed = true; A.a.done = true; this.placed(A.a.item); this.ctx.sfx('click'); if (this.s) { this.s.i++; this.advance(); } }
    }
    // driving a fastener
    if (this.drive && this.s) {
      const f = this.drive.f, d = DUR[f.fx] || 0.6;
      if (this.drive.held) f.prog = Math.min(1, f.prog + dt / d);
      if (f.mesh) {
        f.mesh.visible = true;
        const sink = f.fx === 'screw' ? 0.007 : f.fx === 'nut' ? 0.004 : 0;
        f.mesh.position.copy(f.pos).add(f.dir.clone().multiplyScalar(sink * (1 - f.prog)));
        f.mesh.quaternion.copy(align(f.dir)).multiply(_q.setFromAxisAngle(UP, f.prog * Math.PI * 8));
        if (f.fx === 'solder') f.mesh.scale.setScalar(Math.max(0.05, Math.min(1, f.prog / 0.55)) * (f.scale || 1));
        if (f.fx === 'glue' || f.fx === 'dab' || f.fx === 'zip' || f.fx === 'bend') f.mesh.scale.setScalar(Math.max(0.05, f.prog) * (f.scale || 1));
      }
      if (f.fx === 'solder') {
        this.ctx.meter(true, f.prog, this.ctx.skill());
        if ((!this.ctx.skill() || this.drive.auto) && f.prog >= 0.6) this.seat(f, 'good');
        else if (f.prog >= 1) this.seat(f, 'bridge');
      } else if (f.fx === 'plug') { if (f.prog >= 1) this.seat(f); }
      else if (f.prog >= 1) this.seat(f);
    }
    // tools: home, hovering over the work, or working
    const t = performance.now() / 1000;
    for (const [id, R] of Object.entries(T)) {
      let pos = R.home.pos, quat = R.home.quat, rate = 9;
      if (id === toolId) {
        const f = this.drive && this.drive.f;
        if (f && f.tool === id) {
          pos = _v.copy(f.pos); rate = 22;
          if (f.fx === 'screw') pos.add(f.dir.clone().multiplyScalar(0.0019 + 0.007 * (1 - f.prog)));
          if (f.fx === 'nut') pos.add(f.dir.clone().multiplyScalar(0.004 * (2 - f.prog)));
          if (R.driver) { R.spin += (this.drive.held ? dt * (id === 'propwrench' ? 9 : 16) : 0); quat = align(f.dir).multiply(_q.setFromAxisAngle(UP, R.spin)); }
          else {
            // iron, glue gun, pliers, ties…: held at an angle, tip on the spot, with a little working motion
            const side = _v2.copy(camera.position).sub(f.pos).setY(0).normalize();
            quat = align(f.dir.clone().multiplyScalar(0.75).add(side.multiplyScalar(0.7)));
            if (id !== 'iron') pos.add(f.dir.clone().multiplyScalar(0.002 + Math.abs(Math.sin(t * 12)) * 0.003));
          }
        } else if (this.mouseHit && this.s && this.act && this.act.k === 'fasten') {
          const hf = this.hoverF && this.hoverF.tool === id ? this.hoverF : null;
          if (hf) { pos = _v.copy(hf.pos).add(hf.dir.clone().multiplyScalar(0.012)); const side = _v2.copy(camera.position).sub(hf.pos).setY(0).normalize(); quat = R.driver ? align(hf.dir) : align(hf.dir.clone().multiplyScalar(0.75).add(side.multiplyScalar(0.7))); }
          else { pos = _v.copy(this.mouseHit).add(_v2.set(0, 0.03, 0)); const side = _v2.copy(camera.position).sub(this.mouseHit).setY(0).normalize(); quat = align(UP.clone().multiplyScalar(1).add(side.multiplyScalar(0.55))); }
          rate = 16;
        } else if (this.s && this.act && this.act.k === 'fasten') {
          const p = this.actPos(this.act);
          pos = _v.copy(p).add(_v2.set(0.05, 0.08, 0.05)); quat = align(new THREE.Vector3(0.3, 1, 0.5));
        }
      }
      R.pivot.position.lerp(pos, 1 - Math.exp(-dt * rate));
      R.pivot.quaternion.slerp(quat, 1 - Math.exp(-dt * rate));
    }
    // ghost and markers pulse
    if (this.ghost && !(this.drag && this.drag.near)) { M.ghost.opacity = 0.35 + 0.15 * Math.sin(t * 4); M.ghostEdge.opacity = 0.65 + 0.3 * Math.sin(t * 4); }
    const sc = 1 + 0.18 * Math.sin(t * 6);
    for (const m of this.markers) if (m.children[0] && m.children[0].geometry === G.ring) m.children[0].scale.setScalar(sc);
  }
}
