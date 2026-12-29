// Procedural silver mid-2000s boxy SUV, built in code.
// Method adapted from Meng To's "model-procedural-3d-cars" guide (MIT, Copyright (c) 2026 Meng To):
// measured hard points -> shape-preserving cubic station curves -> body lofted along its length ->
// wheel openings cut from the lower edge -> recessed glass and lamps -> separate spinning/steering wheels.
// No logos or badges of any maker.
import * as THREE from 'three';
import { mergeGeometries as mergeRaw } from 'three/addons/utils/BufferGeometryUtils.js';
function mergeGeometries(list) {
  const clean = list.map(g => { const c = g.index ? g.toNonIndexed() : g.clone(); for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'uv' && k !== 'normal') c.deleteAttribute(k); if (!c.attributes.uv) c.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2)); c.clearGroups(); c.morphAttributes = {}; return c; });
  return mergeRaw(clean);
}

// ---------- measured table (metres) ----------
export const SUV = {
  length: 4.775, width: 1.963, height: 1.80,
  wheelbase: 2.70, track: 1.69,
  tire: { radius: 0.368, width: 0.235, rimRatio: 0.60 },
  axles: { front: 1.36, rear: -1.34 },
  rocker: 0.40, belt: 1.07, roofPeak: 1.80,
  // station: [t = z / halfLength, halfWidth, deck/belt height, shoulder height, lower edge]
  body: [
    [-1.00, 0.84, 1.06, 1.00, 0.52],
    [-0.965, 0.925, 1.075, 1.02, 0.47],
    [-0.90, 0.965, 1.08, 1.03, 0.43],
    [-0.75, 0.980, 1.08, 1.035, 0.405],
    [-0.56, 0.9815, 1.075, 1.035, 0.40],
    [-0.20, 0.9815, 1.07, 1.03, 0.40],
    [0.20, 0.9815, 1.07, 1.03, 0.40],
    [0.45, 0.9815, 1.065, 1.025, 0.40],
    [0.57, 0.9815, 1.055, 1.02, 0.40],
    [0.72, 0.972, 1.025, 0.995, 0.405],
    [0.86, 0.945, 0.975, 0.95, 0.42],
    [0.95, 0.905, 0.93, 0.905, 0.45],
    [1.00, 0.84, 0.90, 0.875, 0.50],
  ],
};

// Shape-preserving cubic (Fritsch-Carlson style harmonic tangents), after Meng To's body-sections.mjs.
function stationCurve(rows, column) {
  const slopes = rows.slice(1).map((row, i) => (row[column] - rows[i][column]) / (row[0] - rows[i][0]));
  const tangents = rows.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === slopes.length) return slopes[i - 1];
    const a = slopes[i - 1], b = slopes[i];
    return a * b <= 0 ? 0 : 2 / (1 / a + 1 / b);
  });
  return (z) => {
    if (z <= rows[0][0]) return rows[0][column];
    if (z >= rows.at(-1)[0]) return rows.at(-1)[column];
    const right = rows.findIndex(row => row[0] > z);
    const left = right - 1, span = rows[right][0] - rows[left][0];
    const t = (z - rows[left][0]) / span, s = 1 - t;
    return s * s * (1 + 2 * t) * rows[left][column] + t * t * (3 - 2 * t) * rows[right][column]
      + span * (s * s * t * tangents[left] - s * t * t * tangents[right]);
  };
}

export function makeSections(design = SUV, archClearance = 0.06) {
  const [width, deck, shoulder, rocker] = [1, 2, 3, 4].map(i => stationCurve(design.body, i));
  return (z) => {
    const t = 2 * z / design.length;
    let cut = rocker(t);
    for (const axleZ of [design.axles.front, design.axles.rear]) {
      const r = design.tire.radius + archClearance, dz = z - axleZ;
      if (Math.abs(dz) < r) cut = Math.max(cut, design.tire.radius * 0.98 + Math.sqrt(r * r - dz * dz));
    }
    return { z, halfWidth: width(t), deck: deck(t), shoulder: shoulder(t), rocker: rocker(t), lower: cut };
  };
}

// ---------- geometry helpers ----------
class GeoBuf {
  constructor() { this.p = []; this.uv = []; this.idx = []; }
  v(x, y, z, u = 0, v = 0) { this.p.push(x, y, z); this.uv.push(u, v); return this.p.length / 3 - 1; }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  tri(a, b, c) { this.idx.push(a, b, c); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

// Cross-section outline of the lower body at station z, right half then mirrored.
// Returns list of [x, y] going counter-clockwise when viewed from +Z? We just keep consistent order.
function lowerOutline(s) {
  const W = s.halfWidth, lo = s.lower, sh = s.shoulder, dk = s.deck;
  const right = [];
  right.push([0, lo - 0.02]);                 // floor centre
  right.push([W * 0.80, lo - 0.01]);          // floor
  right.push([W * 0.97, lo + 0.03]);          // rocker corner
  right.push([W, lo + 0.10]);                 // lower flank
  // flank up to shoulder with a slight bulge
  const flankSteps = 4;
  for (let i = 1; i <= flankSteps; i++) {
    const f = i / flankSteps;
    const y = lo + 0.10 + (sh - lo - 0.10) * f;
    const bulge = Math.sin(f * Math.PI) * 0.012;
    right.push([W + bulge - f * 0.004, y]);
  }
  right.push([W - 0.035, sh + (dk - sh) * 0.55]); // shoulder crease rounding
  right.push([W * 0.86, dk - 0.004]);
  right.push([W * 0.5, dk + 0.012]);
  right.push([0, dk + 0.018]);                 // crown
  const left = right.slice(1, -1).reverse().map(([x, y]) => [-x, y]);
  return right.concat(left); // closed loop: start centre bottom, around right, top, left, back
}

function buildLowerBody(section, zs) {
  const buf = new GeoBuf();
  const rings = zs.map(z => ({ z, pts: lowerOutline(section(z)) }));
  const n = rings[0].pts.length;
  const ids = rings.map(r => r.pts.map(([x, y]) => buf.v(x, y, r.z, x, r.z)));
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      buf.quad(ids[i][k], ids[i][k2], ids[i + 1][k2], ids[i + 1][k]);
    }
  }
  // caps: fan around centroid
  for (const [ri, flip] of [[0, false], [rings.length - 1, true]]) {
    const r = rings[ri];
    const cy = r.pts.reduce((a, p) => a + p[1], 0) / n;
    const c = buf.v(0, cy, r.z);
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      if (flip) buf.tri(c, ids[ri][k], ids[ri][k2]); else buf.tri(c, ids[ri][k2], ids[ri][k]);
    }
  }
  return buf.geo();
}

// Wheel wells: dark inner arches so you never see through the body.
function buildWheelWell(axleZ, halfTrackTireOuter, tireR, bodyHalfW) {
  const buf = new GeoBuf();
  const r = tireR + 0.075, cy = tireR * 0.98;
  const x0 = halfTrackTireOuter - 0.30, x1 = bodyHalfW + 0.03;
  const steps = 14;
  const inner = [], outer = [];
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI * (i / steps);
    const z = axleZ + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    inner.push([buf.v(x0, y, z), buf.v(x0, cy - 0.05, z)]);
    outer.push(buf.v(x1, y, z));
  }
  for (let i = 0; i < steps; i++) {
    buf.quad(outer[i], inner[i][0], inner[i + 1][0], outer[i + 1]);
    buf.quad(inner[i][0], inner[i][1], inner[i + 1][1], inner[i + 1][0]);
  }
  // end walls and inner plate
  return buf.geo();
}

// Greenhouse: pillars + roof as a loft between belt and roof.
function roofProfile(x, hw, crown) { return crown * (1 - (x / hw) * (x / hw)); }

function cabinStations() {
  // [z, halfWidthAtBelt, beltY, halfWidthAtRoof, roofY]
  return [
    { z: -2.31, wb: 0.80, belt: 1.07, wr: 0.76, roof: 1.70 },
    { z: -2.27, wb: 0.875, belt: 1.07, wr: 0.835, roof: 1.765 },
    { z: -2.15, wb: 0.905, belt: 1.07, wr: 0.86, roof: 1.79 },
    { z: -1.60, wb: 0.912, belt: 1.07, wr: 0.865, roof: 1.798 },
    { z: -0.60, wb: 0.912, belt: 1.07, wr: 0.865, roof: 1.80 },
    { z: 0.30, wb: 0.910, belt: 1.07, wr: 0.862, roof: 1.798 },
    { z: 0.62, wb: 0.905, belt: 1.07, wr: 0.85, roof: 1.785 },
    { z: 0.80, wb: 0.895, belt: 1.065, wr: 0.835, roof: 1.765 },
    { z: 1.36, wb: 0.85, belt: 1.035, wr: 0.79, roof: 1.13 },
  ];
}

function cabinRing(st) {
  // outline across the cabin: left belt -> left roof edge -> roof crown -> right roof edge -> right belt
  const pts = [];
  const side = 3;
  pts.push([-st.wb, st.belt]);
  for (let i = 1; i <= side; i++) { const f = i / side; pts.push([-st.wb + (-st.wr + st.wb) * f, st.belt + (st.roof - st.belt) * f]); }
  const top = 6;
  for (let i = 1; i < top; i++) { const x = -st.wr + 2 * st.wr * (i / top); pts.push([x, st.roof + roofProfile(x, st.wr, 0.025)]); }
  for (let i = 0; i < side; i++) { const f = i / side; pts.push([st.wr + (st.wb - st.wr) * f, st.roof + (st.belt - st.roof) * f]); }
  pts.push([st.wb, st.belt]);
  return pts;
}

function buildCabinShell() {
  const sts = cabinStations();
  const buf = new GeoBuf();
  const rings = sts.map(cabinRing);
  const n = rings[0].length;
  const ids = rings.map((r, i) => r.map(([x, y]) => buf.v(x, y, sts[i].z)));
  const sides = new GeoBuf();
  const sids = sts.map((st, i) => rings[i].map(([x, y]) => sides.v(x, y, st.z)));
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n - 1; k++) {
    // last segment is the sloped front face (windshield + A pillars): keep it dark, glass and pillars sit on it
    const roof = k >= 3 && k <= 8 && i !== rings.length - 2;
    const b = roof ? buf : sides, I = roof ? ids : sids;
    b.quad(I[i][k], I[i + 1][k], I[i + 1][k + 1], I[i][k + 1]);
  }
  // close the rear face of the roof cap
  return { geo: buf.geo(), sides: sides.geo(), sts };
}

// Window openings on the cabin, described in (z, t) where t is 0 at belt and 1 at roof edge.
// We build glass as inset panels following the cabin side surface.
function sidePoint(sts, z, t, side, inset = 0) {
  // interpolate station at z
  let i = 0; while (i < sts.length - 2 && sts[i + 1].z < z) i++;
  const a = sts[i], b = sts[i + 1];
  const f = THREE.MathUtils.clamp((z - a.z) / (b.z - a.z), 0, 1);
  const wb = THREE.MathUtils.lerp(a.wb, b.wb, f), wr = THREE.MathUtils.lerp(a.wr, b.wr, f);
  const belt = THREE.MathUtils.lerp(a.belt, b.belt, f), roof = THREE.MathUtils.lerp(a.roof, b.roof, f);
  const x = THREE.MathUtils.lerp(wb, wr, t) - inset;
  const y = THREE.MathUtils.lerp(belt, roof, t);
  return [side * x, y, z];
}

function sideGlassPanel(sts, z0, z1, side, inset, t0 = 0.08, t1 = 0.93, skew = null) {
  const buf = new GeoBuf();
  const cols = 6, rows = 3;
  const ids = [];
  for (let c = 0; c <= cols; c++) {
    const f = c / cols;
    const zz0 = skew ? THREE.MathUtils.lerp(skew.z0b, skew.z0t, 0) : z0;
    const row = [];
    for (let r = 0; r <= rows; r++) {
      const g = r / rows;
      const t = THREE.MathUtils.lerp(t0, t1, g);
      let za = z0, zb = z1;
      if (skew) { za = THREE.MathUtils.lerp(skew.z0b, skew.z0t, g); zb = THREE.MathUtils.lerp(skew.z1b, skew.z1t, g); }
      const z = THREE.MathUtils.lerp(za, zb, f);
      const [x, y] = sidePoint(sts, z, t, side, inset);
      row.push(buf.v(x, y, z, f, g));
    }
    ids.push(row);
  }
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    if (side > 0) buf.quad(ids[c][r], ids[c][r + 1], ids[c + 1][r + 1], ids[c + 1][r]);
    else buf.quad(ids[c][r], ids[c + 1][r], ids[c + 1][r + 1], ids[c][r + 1]);
  }
  return buf.geo();
}

function endGlassPanel(sts, zAt, inset, sideInsetT = 0.06) {
  // windshield / rear window across the cabin front/back face, slightly inset along z
  const buf = new GeoBuf();
  const st = sts;
  const cols = 8, rows = 3;
  const ids = [];
  for (let r = 0; r <= rows; r++) {
    const t = THREE.MathUtils.lerp(0.04, 0.95, r / rows);
    const row = [];
    for (let c = 0; c <= cols; c++) {
      const u = c / cols * 2 - 1;
      const [x, y, z] = sidePoint(st, zAt, t, 1, inset + 0.0);
      const xx = x * Math.abs(u) * 0.93;
      // crown lift on top rows
      row.push(buf.v(u >= 0 ? xx : -xx, y, z + inset * Math.sign(zAt) * -1 + 0, c / cols, r / rows));
    }
    ids.push(row);
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) buf.quad(ids[r][c], ids[r][c + 1], ids[r + 1][c + 1], ids[r + 1][c]);
  return buf.geo();
}

// ---------- wheels ----------
function buildWheel(design, detail) {
  const { radius: R, width: Wd, rimRatio } = design.tire;
  const rimR = R * rimRatio;
  const tire = [], rim = [], dark = [];
  const seg = detail === 'low' ? 18 : 30;
  // tyre profile (revolved around X axis): [axial offset, radius]
  const hw = Wd / 2;
  const prof = [
    [-hw * 0.72, rimR - 0.005], [-hw * 0.92, rimR + 0.035], [-hw, rimR + 0.11], [-hw * 1.0, R - 0.045],
    [-hw * 0.90, R - 0.008], [-hw * 0.72, R], [hw * 0.72, R], [hw * 0.90, R - 0.008],
    [hw, R - 0.045], [hw, rimR + 0.11], [hw * 0.92, rimR + 0.035], [hw * 0.72, rimR - 0.005],
  ];
  const pts = prof.map(([a, r]) => new THREE.Vector2(r, a));
  const tg = new THREE.LatheGeometry(pts, seg);
  tg.rotateZ(-Math.PI / 2); // lathe axis Y -> X
  tire.push(tg);
  // tread blocks
  if (detail !== 'low') {
    const blocks = 34;
    for (let i = 0; i < blocks; i++) {
      const a = (i / blocks) * Math.PI * 2;
      const b = new THREE.BoxGeometry(Wd * 0.78, 0.012, 0.034);
      b.rotateX(a); b.translate(0, Math.cos(a) * (R + 0.002), Math.sin(a) * (R + 0.002));
      tire.push(b);
    }
  }
  // rim: barrel + face
  const barrel = new THREE.CylinderGeometry(rimR, rimR, Wd * 0.8, seg, 1, true);
  barrel.rotateZ(Math.PI / 2); rim.push(barrel);
  const face = new THREE.CylinderGeometry(rimR * 0.98, rimR * 0.98, 0.02, seg);
  face.rotateZ(Math.PI / 2); face.translate(hw * 0.55, 0, 0); rim.push(face);
  const lip = new THREE.TorusGeometry(rimR * 0.97, 0.012, 6, seg);
  lip.rotateY(Math.PI / 2); lip.translate(hw * 0.8, 0, 0); rim.push(lip);
  // 5 split spokes
  const spokes = 5;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    for (const off of [-0.075, 0.075]) {
      const s = new THREE.BoxGeometry(0.025, rimR * 0.86, 0.045);
      s.translate(0, rimR * 0.5, 0);
      s.rotateX(a + off);
      s.translate(hw * 0.58, 0, 0);
      rim.push(s);
    }
  }
  const hub = new THREE.CylinderGeometry(rimR * 0.26, rimR * 0.26, 0.03, 16);
  hub.rotateZ(Math.PI / 2); hub.translate(hw * 0.62, 0, 0); rim.push(hub);
  // dark brake disc behind spokes
  const disc = new THREE.CylinderGeometry(rimR * 0.8, rimR * 0.8, 0.015, seg);
  disc.rotateZ(Math.PI / 2); disc.translate(hw * 0.25, 0, 0); dark.push(disc);
  const back = new THREE.CircleGeometry(rimR, seg); back.rotateY(-Math.PI / 2); back.translate(-hw * 0.6, 0, 0); dark.push(back);
  return {
    tire: mergeGeometries(tire.map(g => g.toNonIndexed())),
    rim: mergeGeometries(rim.map(g => g.toNonIndexed())),
    dark: mergeGeometries(dark.map(g => g.toNonIndexed())),
  };
}

// ---------- small parts ----------
function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz);
  g.translate(x, y, z); return g;
}

export function buildSUV(materials, detail = 'high') {
  const D = SUV;
  const section = makeSections(D, 0.065);
  const root = new THREE.Group(); root.name = 'suv';
  const L2 = D.length / 2;

  // station list, denser around arches
  const zs = [];
  const nz = detail === 'low' ? 44 : 84;
  for (let i = 0; i <= nz; i++) zs.push(-L2 + (D.length * i) / nz);
  for (const az of [D.axles.front, D.axles.rear]) for (let k = -6; k <= 6; k++) zs.push(az + k * 0.068);
  zs.sort((a, b) => a - b);
  const zsu = zs.filter((z, i) => z >= -L2 && z <= L2 && (i === 0 || z - zs[i - 1] > 1e-4));

  const paintGeos = [buildLowerBody(section, zsu)];
  const darkGeos = [], glassGeos = [], chromeGeos = [], lampFrontGeos = [], lampRearGeos = [], amberGeos = [], blackTrimGeos = [], housingGeos = [], projectorGeos = [];

  // wheel wells (both sides, both axles)
  for (const az of [D.axles.front, D.axles.rear]) for (const side of [-1, 1]) {
    const g = buildWheelWell(az, D.track / 2 + D.tire.width / 2, D.tire.radius, section(az).halfWidth);
    if (side < 0) g.scale(-1, 1, 1);
    darkGeos.push(g.toNonIndexed());
  }

  // cabin: dark interior tub, glasshouse panels sitting proud of it, painted pillars and roof
  const { sts } = buildCabinShell();
  const shell = buildCabinShell();
  paintGeos.push(shell.geo.toNonIndexed());          // roof skin
  darkGeos.push(shell.sides.toNonIndexed());         // dark interior / window recess
  // interior floor of the cabin so you never see through
  darkGeos.push(box(1.7, 0.04, 3.0, 0, 1.06, -0.75).toNonIndexed());

  const pillarGeos = [], sealGeos = [];
  // strip between two (z,t) pairs on a cabin side, offset outward
  const sideStrip = (side, a, b, width, out, thick = 0.02) => {
    const [x0, y0] = sidePoint(sts, a[0], a[1], side, -out);
    const [x1, y1] = sidePoint(sts, b[0], b[1], side, -out);
    const len = Math.hypot(b[0] - a[0], y1 - y0, x1 - x0);
    const g = new THREE.BoxGeometry(thick, len + width * 0.5, width);
    const dir = new THREE.Vector3(x1 - x0, y1 - y0, b[0] - a[0]).normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    g.translate(side * ((Math.abs(x0) + Math.abs(x1)) / 2), (y0 + y1) / 2, (a[0] + b[0]) / 2);
    return g.toNonIndexed();
  };
  const windows = [
    { zb0: 0.75, zt0: 0.20, zb1: -0.17, zt1: -0.17 },   // front door
    { zb0: -0.29, zt0: -0.29, zb1: -1.09, zt1: -1.09 }, // rear door
    { zb0: -1.21, zt0: -1.21, zb1: -2.06, zt1: -1.93 }, // quarter
  ];
  const glassAt = (side, w, out, shrinkZ, t0, t1) => sideGlassPanel(sts, 0, 0, side, -out, t0, t1,
    { z0b: w.zb0 + shrinkZ, z0t: w.zt0 + shrinkZ, z1b: w.zb1 - shrinkZ, z1t: w.zt1 - shrinkZ });
  for (const side of [-1, 1]) {
    for (const w of windows) {
      sealGeos.push(glassAt(side, w, 0.004, 0.0, 0.05, 0.95).toNonIndexed());   // black seal surround
      glassGeos.push(glassAt(side, w, 0.012, 0.025, 0.09, 0.91).toNonIndexed());
    }
    // A pillar: from belt at windshield base to roof front corner
    pillarGeos.push(sideStrip(side, [1.36, 0.0], [0.80, 1.0], 0.09, 0.012, 0.03));
    // B and C pillars
    pillarGeos.push(sideStrip(side, [-0.23, 0.0], [-0.23, 1.0], 0.07, 0.012, 0.03));
    pillarGeos.push(sideStrip(side, [-1.15, 0.0], [-1.15, 1.0], 0.07, 0.012, 0.03));
    // D pillar / rear quarter panel behind glass
    pillarGeos.push(sideStrip(side, [-2.17, 0.0], [-2.10, 1.0], 0.2, 0.010, 0.03));
    // roof rail edge above windows
    pillarGeos.push(sideStrip(side, [0.80, 0.985], [-2.22, 0.985], 0.05, 0.008, 0.03));
    // belt strip under windows
    pillarGeos.push(sideStrip(side, [0.80, 0.02], [-2.24, 0.02], 0.05, 0.008, 0.03));
  }
  paintGeos.push(...pillarGeos);
  blackTrimGeos.push(...sealGeos);

  // windshield and rear glass: panels laid on the sloped end faces
  const endPanel = (zBelt, zRoof, beltY, roofY, halfWBottom, halfWTop, out, shrink = 0) => {
    const buf = new GeoBuf();
    const dz = zRoof - zBelt, dy = roofY - beltY;
    const len = Math.hypot(dz, dy);
    const nz = dy / len, ny = -dz / len; // outward normal in z-y (points forward if dz<0?)
    const sgn = Math.sign(zBelt) || 1;
    const cols = 8, rows = 4, ids = [];
    for (let r = 0; r <= rows; r++) {
      const t = shrink + (1 - 2 * shrink) * (r / rows);
      const row = [];
      for (let c = 0; c <= cols; c++) {
        const u = (c / cols) * 2 - 1;
        const hw = THREE.MathUtils.lerp(halfWBottom, halfWTop, t) * (1 - shrink * 0.6);
        const crown = 0.03 * (1 - u * u) * t;
        const z = THREE.MathUtils.lerp(zBelt, zRoof, t) + sgn * out + sgn * crown;
        const y = THREE.MathUtils.lerp(beltY, roofY, t) + out * 0.6;
        row.push(buf.v(u * hw, y, z, c / cols, r / rows));
      }
      ids.push(row);
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (sgn > 0) buf.quad(ids[r][c], ids[r][c + 1], ids[r + 1][c + 1], ids[r + 1][c]);
      else buf.quad(ids[r][c], ids[r + 1][c], ids[r + 1][c + 1], ids[r][c + 1]);
    }
    return buf.geo().toNonIndexed();
  };
  blackTrimGeos.push(endPanel(1.36, 0.80, 1.035, 1.765, 0.85, 0.835, 0.006));
  glassGeos.push(endPanel(1.36, 0.80, 1.035, 1.765, 0.85, 0.835, 0.012, 0.06));
  blackTrimGeos.push(endPanel(-2.31, -2.25, 1.07, 1.77, 0.80, 0.77, 0.006));
  glassGeos.push(endPanel(-2.31, -2.25, 1.07, 1.77, 0.80, 0.77, 0.014, 0.06));

  // ---------- front clip: shaped bumper, grille, headlamps ----------
  // bumper cross-section in plan: rounded front corners, follows the nose width
  const bumperShape = (halfW, zFront, zBack, corner) => {
    const sh = new THREE.Shape();
    sh.moveTo(-halfW, zBack);
    sh.lineTo(-halfW, zFront - corner);
    sh.quadraticCurveTo(-halfW, zFront, -halfW + corner, zFront);
    sh.lineTo(halfW - corner, zFront);
    sh.quadraticCurveTo(halfW, zFront, halfW, zFront - corner);
    sh.lineTo(halfW, zBack);
    sh.closePath();
    return sh;
  };
  const extrudeY = (shape, y0, y1, bevel = 0.02) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0 - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 });
    g.rotateX(Math.PI / 2); // shape (x, z) -> world (x, z); extrusion -> +Y
    g.computeBoundingBox();
    g.translate(0, y0 - g.boundingBox.min.y, 0);
    return g;
  };
  const noseW = section(L2 - 0.05).halfWidth;
  // upper bumper in body colour, slightly proud of the nose
  paintGeos.push(extrudeY(bumperShape(noseW + 0.015, L2 + 0.07, L2 - 0.45, 0.26), 0.56, 0.75, 0.025));
  // lower bumper in dark grey plastic, wraps a touch further
  blackTrimGeos.push(extrudeY(bumperShape(noseW + 0.02, L2 + 0.05, L2 - 0.45, 0.28), 0.33, 0.56, 0.02).toNonIndexed());
  // lower intake and fog lamps
  darkGeos.push(box(0.86, 0.12, 0.03, 0, 0.445, L2 + 0.045).toNonIndexed());
  for (const side of [-1, 1]) {
    lampFrontGeos.push(box(0.14, 0.07, 0.025, side * 0.68, 0.445, L2 + 0.04).toNonIndexed());
  }
  // grille: dark recess set into the nose between the headlamps, three horizontal chrome bars
  blackTrimGeos.push(box(1.06, 0.24, 0.05, 0, 0.835, L2 - 0.03).toNonIndexed());
  for (const y of [0.885, 0.835, 0.785]) chromeGeos.push(box(1.02, 0.028, 0.03, 0, y, L2 + 0.0).toNonIndexed());
  // headlamps: clear lens housings wrapping from the grille to the fender corner, with projector bowls
  for (const side of [-1, 1]) {
    const lampShape = new THREE.Shape();
    lampShape.moveTo(0.54, L2 - 0.005);
    lampShape.lineTo(0.80, L2 - 0.005);
    lampShape.quadraticCurveTo(0.93, L2 - 0.03, 0.955, L2 - 0.20);
    lampShape.lineTo(0.95, L2 - 0.27);
    lampShape.lineTo(0.56, L2 - 0.20);
    lampShape.closePath();
    // dark housing behind, clear lens in front, bright projector bowls inside
    const housing = extrudeY(lampShape, 0.755, 0.95, 0.012);
    if (side < 0) housing.scale(-1, 1, 1);
    housing.translate(0, 0, 0.0); housingGeos.push(housing);
    const lensShape = lampShape.clone();
    const lens = extrudeY(lampShape, 0.95, 0.962, 0.004);
    if (side < 0) lens.scale(-1, 1, 1);
    lens.translate(0, 0, 0.004); lampFrontGeos.push(lens);
    const bezel = extrudeY(lampShape, 0.745, 0.756, 0); bezel.translate(0, 0, -0.05); if (side < 0) bezel.scale(-1, 1, 1);
    blackTrimGeos.push(bezel);
    for (const [px, pr] of [[0.65, 0.062], [0.79, 0.05]]) {
      const bowl = new THREE.CylinderGeometry(pr, pr * 0.75, 0.05, 16);
      bowl.rotateX(Math.PI / 2); bowl.translate(side * px, 0.855, L2 - 0.012);
      chromeGeos.push(bowl.toNonIndexed());
      const bulb = new THREE.CylinderGeometry(pr * 0.55, pr * 0.55, 0.012, 14);
      bulb.rotateX(Math.PI / 2); bulb.translate(side * px, 0.855, L2 + 0.016);
      projectorGeos.push(bulb.toNonIndexed());
    }
    // amber indicator at the outer corner
    const ind = box(0.07, 0.19, 0.08, side * 0.935, 0.855, L2 - 0.15, 0, side * 0.55);
    amberGeos.push(ind.toNonIndexed());
  }
  // bonnet shut lines: thin dark seams from the grille back toward the windshield
  for (const side of [-1, 1]) darkGeos.push(box(0.012, 0.006, 0.95, side * 0.62, section(1.8).deck + 0.02, 1.78).toNonIndexed());

  // side cladding: lower door strip and rocker
  for (const side of [-1, 1]) {
    
    blackTrimGeos.push(box(0.012, 0.09, 2.25, side * 0.978, 0.43, 0.0).toNonIndexed());
    // arch lip flares
    for (const az of [D.axles.front, D.axles.rear]) {
      const r = D.tire.radius + 0.065;
      const tor = new THREE.TorusGeometry(r, 0.022, 6, detail === 'low' ? 12 : 22, Math.PI);
      tor.rotateY(Math.PI / 2); tor.translate(side * 0.985, D.tire.radius * 0.98, az);
      blackTrimGeos.push(tor.toNonIndexed());
    }
    // door handles
    for (const zc of [0.22, -0.70]) chromeGeos.push(box(0.025, 0.035, 0.16, side * 0.99, 0.96, zc).toNonIndexed());
    // mirrors
    blackTrimGeos.push(box(0.05, 0.05, 0.06, side * 0.93, 1.10, 0.80).toNonIndexed());
    paintGeos.push(box(0.20, 0.11, 0.10, side * 1.05, 1.14, 0.78).toNonIndexed());
    darkGeos.push(box(0.005, 0.09, 0.17, side * 1.05, 1.14, 0.725).toNonIndexed());
  }
  // roof rails
  for (const side of [-1, 1]) {
    blackTrimGeos.push(box(0.04, 0.035, 1.9, side * 0.66, 1.825, -0.75).toNonIndexed());
    for (const zc of [-1.62, 0.12]) blackTrimGeos.push(box(0.05, 0.035, 0.08, side * 0.66, 1.80, zc).toNonIndexed());
  }
  // antenna
  blackTrimGeos.push(new THREE.CylinderGeometry(0.006, 0.01, 0.2, 6).translate(-0.55, 1.89, -1.95).toNonIndexed());

  // ---------- rear clip: tailgate, tail lamps, rear bumper, plate, handle, wiper ----------
  const plateGeos = [], clearRearGeos = [];
  {
    const tz = (y) => { // tailgate outer surface z at height y (tailgate leans slightly)
      return -L2 - 0.004 + (y - 0.5) * 0.012;
    };
    // hatch seam: thin dark lines outlining the tailgate, from the bumper up to the roof
    for (const side of [-1, 1]) darkGeos.push(box(0.012, 1.2, 0.008, side * 0.80, 1.12, tz(1.12) - 0.004).toNonIndexed());
    darkGeos.push(box(1.6, 0.012, 0.008, 0, 0.535, tz(0.535) - 0.004).toNonIndexed());
    // tail lamps: tall vertical units at the rear corners, red over clear over red, with a dark surround
    for (const side of [-1, 1]) {
      const lx = side * 0.80;
      blackTrimGeos.push(box(0.17, 0.66, 0.03, lx, 0.83, -L2 + 0.004).toNonIndexed());
      lampRearGeos.push(box(0.13, 0.27, 0.035, lx, 1.005, -L2 - 0.012).toNonIndexed());
      lampRearGeos.push(box(0.13, 0.17, 0.035, lx, 0.585, -L2 - 0.012).toNonIndexed());
      clearRearGeos.push(box(0.13, 0.15, 0.036, lx, 0.745, -L2 - 0.013).toNonIndexed());
      // lamp wraps a little onto the side
      lampRearGeos.push(box(0.02, 0.60, 0.10, side * 0.905, 0.83, -L2 + 0.06).toNonIndexed());
    }
    // tailgate handle / licence recess trim
    blackTrimGeos.push(box(0.62, 0.05, 0.02, 0, 0.80, tz(0.80) - 0.01).toNonIndexed());
    chromeGeos.push(box(0.20, 0.03, 0.025, 0.0, 0.765, tz(0.765) - 0.02).toNonIndexed());
    // blank made-up plate in a dark frame
    blackTrimGeos.push(box(0.36, 0.19, 0.02, 0, 0.66, tz(0.66) - 0.012).toNonIndexed());
    plateGeos.push(box(0.32, 0.15, 0.012, 0, 0.66, tz(0.66) - 0.024).toNonIndexed());
    // rear wiper: arm + blade lying on the lower rear glass
    const wiper = box(0.46, 0.018, 0.018, 0.06, 1.17, -2.318, 0, 0, 0.16);
    blackTrimGeos.push(wiper.toNonIndexed());
    blackTrimGeos.push(box(0.05, 0.035, 0.03, -0.15, 1.13, -2.315).toNonIndexed());
    // rear bumper: body-colour top band, dark lower bumper with step pad
    const rearShape = (halfW, zBack, zFront, corner) => {
      const sh = new THREE.Shape();
      sh.moveTo(-halfW, zFront);
      sh.lineTo(-halfW, zBack + corner);
      sh.quadraticCurveTo(-halfW, zBack, -halfW + corner, zBack);
      sh.lineTo(halfW - corner, zBack);
      sh.quadraticCurveTo(halfW, zBack, halfW, zBack + corner);
      sh.lineTo(halfW, zFront);
      sh.closePath();
      return sh;
    };
    const tailW = section(-L2 + 0.05).halfWidth;
    paintGeos.push(extrudeY(rearShape(tailW + 0.012, -L2 - 0.06, -L2 + 0.4, 0.22), 0.55, 0.66, 0.015));
    blackTrimGeos.push(extrudeY(rearShape(tailW + 0.02, -L2 - 0.08, -L2 + 0.4, 0.24), 0.32, 0.55, 0.02).toNonIndexed());
    darkGeos.push(box(0.9, 0.05, 0.16, 0, 0.555, -L2 - 0.02).toNonIndexed()); // step pad on top of bumper
  }

  const add = (geos, mat, cast = true) => {
    if (!geos.length) return null;
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.castShadow = cast; m.receiveShadow = true; root.add(m); return m;
  };
  add(paintGeos, materials.paint);
  add(darkGeos, materials.well, false);
  add(blackTrimGeos, materials.plastic);
  add(chromeGeos, materials.chrome);
  add(glassGeos, materials.glass, false);
  const head = add(lampFrontGeos, materials.headlamp, false);
  const tail = add(lampRearGeos, materials.taillamp, false);
  add(amberGeos, materials.amber, false);
  add(clearRearGeos, materials.reverseLamp, false);
  add(plateGeos, materials.plate, false);
  add(projectorGeos, materials.projector, false);
  add(housingGeos, materials.lampHousing, false);

  // wheels: steer pivot -> spin
  const wg = buildWheel(D, detail);
  const wheels = [];
  const hx = D.track / 2;
  for (const [name, z, front] of [['FL', D.axles.front, true], ['FR', D.axles.front, true], ['RL', D.axles.rear, false], ['RR', D.axles.rear, false]]) {
    const side = name[1] === 'L' ? -1 : 1;
    const pivot = new THREE.Group();
    pivot.position.set(side * hx, D.tire.radius * 0.98, z);
    const spin = new THREE.Group();
    for (const [geo, mat] of [[wg.tire, materials.tire], [wg.rim, materials.rim], [wg.dark, materials.well]]) {
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; if (side < 0) m.scale.x = -1; spin.add(m);
    }
    pivot.add(spin); root.add(pivot);
    wheels.push({ name, pivot, spin, front, side });
  }
  root.userData = { wheels, head, tail, length: D.length, width: D.width };
  return root;
}
