// Arcade driving: bicycle-model yaw, speed-sensitive steering, lateral grip, simple circle-vs-shape collision.
import * as THREE from 'three';

export const TUNE = {
  maxSpeed: 36.0,        // m/s ~ 130 km/h (was 28 ~ 101 km/h)
  maxReverse: 8.0,       // m/s ~ 29 km/h (was 6.0 ~ 21.6 km/h): backing up is quicker
  accel: 15.2,           // was 20.0 (11.5 before that): eased off a little per Kyler
  brake: 26.0,
  reverseAccel: 8.5,     // was 3.5: brisk reverse pull
  drag: 0.12,            // was 0.24: lighter, keeps pulling at speed
  rolling: 0.3,          // was 0.6
  wheelbase: 2.7,
  maxSteer: 0.40,        // rad at low speed (was 0.41): more confident arcade turn-in
  steerHighFrac: 0.28,   // fraction of maxSteer left at top speed
  steerRate: 3.6,        // turn-in (was 2.6): snappy Saints Row 2-style response
  steerReturn: 7.5,     // return-to-centre / reversing direction (was 5.0)
  grip: 30.0,            // planted 4x4-style lateral grip (was 10.0)
  driftGrip: 1.7,        // rear grip while holding Drift (handbrake) + steering
  driftYawKick: 0.85,    // rad/s extra yaw that steps the tail out
  maxDriftSlip: 0.60,    // rad (~34 deg) slip clamp while drifting: stylish, no spin-outs
  laneYawAccel: 16.0,    // m/s^2: caps yaw rate outside drift as speed rises
  yawDamping: 18.0,      // smooths yaw outside drift; no overshoot
  throttleResponse: 100,
  rollScale: 1,
  maxSlip: 0.025,         // rad slip clamp otherwise
};

export class Vehicle {
  constructor(model) {
    this.model = model;
    this.reset(0, -44, 0);
  }
  reset(x, z, heading) {
    this.x = x; this.z = z; this.heading = heading; // heading 0 = facing +Z
    this.vx = 0; this.vz = 0;
    this.steer = 0; this.speed = 0;
    this.wheelSpin = 0;
    this.hit = 0; this.impact = 0;
    this.roll = 0; this.pitch = 0; this.prevVf = 0;
    this.slip = 0; this.vLat = 0; this.driftAmount = 0; this.yawRate = 0; this.throttleNow = 0;
    this.sync();
  }
  get forward() { return [Math.sin(this.heading), Math.cos(this.heading)]; }
  update(dt, input, colliders) {
    const T = TUNE;
    if (!(dt > 0)) return;
    const f = this.forward;
    let vf = this.vx * f[0] + this.vz * f[1];
    // Throttle response: instant at 100%, otherwise a proportional build-up.
    const wanted = THREE.MathUtils.clamp(input.throttle || 0, 0, 1);
    if (T.throttleResponse >= 100 || wanted <= this.throttleNow) this.throttleNow = wanted;
    else {
      const rate = 0.35 + 9 * Math.pow(T.throttleResponse / 100, 2);
      this.throttleNow = Math.min(wanted, this.throttleNow + rate * dt);
    }
    // longitudinal
    if (this.throttleNow > 0) {
      const sp = Math.max(0, vf) / T.maxSpeed;
      const launch = 1 + 0.22 * (1 - Math.min(1, sp / 0.3));
      vf += T.accel * launch * this.throttleNow * dt * (1 - sp * sp * 0.7);
    }
    if (input.brake > 0) {
      if (vf > 0.3) vf = Math.max(0.3, vf - T.brake * input.brake * dt);
      else vf -= T.reverseAccel * input.brake * dt;
    }
    vf *= Math.exp(-T.drag * dt);
    vf -= Math.sign(vf) * Math.min(Math.abs(vf), T.rolling * dt);
    vf = THREE.MathUtils.clamp(vf, -T.maxReverse, T.maxSpeed);
    // Proportional steering: one response curve, controlled by the steering speed setting.
    const sn = Math.min(1, Math.abs(vf) / T.maxSpeed);
    const speedFactor = 1 - (1 - T.steerHighFrac) * Math.pow(sn, 0.7);
    const cmd = THREE.MathUtils.clamp(input.steer || 0, -1, 1);
    const target = -cmd * T.maxSteer * speedFactor; // input.steer +1 = right
    const returning = Math.abs(target) < Math.abs(this.steer) || (target * this.steer < 0);
    const rate = returning ? T.steerReturn : T.steerRate;
    this.steer += (target - this.steer) * (1 - Math.exp(-rate * dt * 2.2));
    let yawRate = (vf / T.wheelbase) * Math.tan(this.steer);
    // arcade drift: handbrake + steering at speed breaks rear grip and kicks the tail out
    const driftHeld = !!input.drift && vf > 5.0;
    const steerAmt = Math.min(1, Math.abs(this.steer) / Math.max(0.05, T.maxSteer * speedFactor));
    const wantDrift = driftHeld && Math.abs(cmd) > 0.1 ? 1 : 0;
    this.driftAmount += (wantDrift - this.driftAmount) * (1 - Math.exp(-(wantDrift ? 9 : 12) * dt));
    // Low grip softens tight high-speed turns; no second smoothing filter on yaw.
    const capped = THREE.MathUtils.clamp(yawRate,
      -T.laneYawAccel / Math.max(Math.abs(vf), 1.0),
       T.laneYawAccel / Math.max(Math.abs(vf), 1.0));
    if (vf === 0) yawRate = 0;
    const driftYaw = yawRate + Math.sign(this.steer) * T.driftYawKick * steerAmt * this.driftAmount * Math.min(1, vf / 14);
    yawRate = capped + (driftYaw - capped) * (this.driftAmount > 0.01 ? this.driftAmount : 0);
    this.yawRate = yawRate;
    const pf = this.forward;
    const plat = [-pf[1], pf[0]];
    const vlatPrev = this.vx * plat[0] + this.vz * plat[1];
    const dpsi = yawRate * dt;
    this.heading += dpsi;
    const nf = this.forward;
    const lat = [-nf[1], nf[0]];
    let vlat = vlatPrev * Math.cos(dpsi) + vf * Math.sin(dpsi);
    const loose = THREE.MathUtils.clamp((30 - T.grip) / 25, 0, 1);
    const normalSlip = 0.30 * Math.sqrt(loose);
    if (this.driftAmount > 0.01) {
      const g = T.grip + (T.driftGrip - T.grip) * this.driftAmount;
      vlat *= Math.exp(-g * dt);
    } else if (loose > 0 && Math.abs(vf) > 1) {
      vlat *= Math.exp(-T.grip * Math.max(0.35, 1 - loose * 0.65) * dt);
    } else vlat = 0;
    const driftLimit = Math.max(normalSlip, T.maxDriftSlip);
    const lim = normalSlip + (driftLimit - normalSlip) * this.driftAmount;
    const maxLat = Math.tan(lim) * Math.max(Math.abs(vf), 0.5);
    if (this.driftAmount <= 0.01 && loose <= 0) vlat = 0;
    else if (Math.abs(vlat) > maxLat) vlat = Math.sign(vlat) * maxLat;
    this.vLat = vlat;
    this.slip = Math.atan2(vlat, Math.max(Math.abs(vf), 0.5));
    this.vx = nf[0] * vf + lat[0] * vlat;
    this.vz = nf[1] * vf + lat[1] * vlat;
    if (driftHeld) {
      const k = Math.exp(-1.2 * dt); this.vx *= k; this.vz *= k;
    }
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.speed = vf;
    const k = 1 - Math.exp(-(T.rollScale > 2 ? 5 : 9) * dt);
    const rr = 0.05 * Math.min(T.rollScale, 2.2);
    const wantRoll = THREE.MathUtils.clamp((yawRate * vf * 0.0022 - (this.slip || 0) * 0.06) * T.rollScale, -rr, rr);
    const acc = (vf - this.prevVf) / Math.max(dt, 1e-4); this.prevVf = vf;
    const wantPitch = THREE.MathUtils.clamp(-acc * 0.0016 * Math.sqrt(T.rollScale), -0.035, 0.035);
    this.roll += (wantRoll - this.roll) * k;
    this.pitch += (wantPitch - this.pitch) * k;
    this.wheelSpin += (vf / 0.368) * dt;
    this.collide(colliders);
    this.sync();
  }
  collide(colliders) {
    // Car as an oriented box (matches the 4.775 x 1.963 m body) tested against axis-aligned boxes and circles.
    // Nearby colliders come from a spatial hash built once on the collider array, so each check is O(1).
    const grid = colliders.grid || buildGrid(colliders);
    const f = this.forward;
    const fx = f[0], fz = f[1], rx = fz, rz = -fx; // right axis
    const reach = Math.hypot(CAR_HALF_L, CAR_HALF_W) + 0.6;
    const near = queryGrid(grid, this.x - reach, this.z - reach, this.x + reach, this.z + reach);
    let impact = 0;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (let k = 0; k < near.length; k++) {
        const c = near[k];
        const hit = c.type === 'circle' ? obbVsCircle(this.x, this.z, fx, fz, rx, rz, c) : obbVsAabb(this.x, this.z, fx, fz, rx, rz, c);
        if (!hit) continue;
        const { nx, nz, pen } = hit;
        this.x += nx * pen; this.z += nz * pen; moved = true;
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          const inward = -vn;
          // gentle bounce only on firm hits, otherwise just stop the inward motion
          const bounce = inward > 4 ? 0.12 : 0;
          this.vx -= (1 + bounce) * vn * nx; this.vz -= (1 + bounce) * vn * nz;
          // scrape friction along the surface so the car slides along fences/walls instead of sticking
          const tx = -nz, tz = nx;
          const vt = this.vx * tx + this.vz * tz;
          const drop = Math.min(Math.abs(vt), 0.10 * inward + 0.02 * Math.abs(vt));
          this.vx -= Math.sign(vt) * drop * tx; this.vz -= Math.sign(vt) * drop * tz;
          if (inward > impact) impact = inward;
        }
      }
      if (!moved) break;
    }
    if (impact > 2.0) this.hit = Math.max(this.hit, Math.min(1, impact / 14));
    // keep the scalar speed consistent with the resolved velocity
    const nf = this.forward;
    this.speed = this.vx * nf[0] + this.vz * nf[1];
  }
  sync() {
    this.model.position.set(this.x, 0, this.z);
    this.model.rotation.set(this.pitch || 0, this.heading, this.roll || 0, 'YXZ');
    const wheels = this.model.userData.wheels || [];
    for (const w of wheels) {
      w.spin.rotation.x = this.wheelSpin;
      if (w.front) w.pivot.rotation.y = this.steer;
    }
  }
}

// ---------- collision helpers ----------
const CAR_HALF_L = 4.775 / 2, CAR_HALF_W = 1.963 / 2;
const CELL = 8;

export function buildGrid(colliders) {
  const cells = new Map();
  const key = (i, j) => i * 100000 + j;
  colliders.forEach((c, idx) => {
    const ex = c.type === 'circle' ? c.r : c.hw, ez = c.type === 'circle' ? c.r : c.hd;
    const i0 = Math.floor((c.x - ex) / CELL), i1 = Math.floor((c.x + ex) / CELL);
    const j0 = Math.floor((c.z - ez) / CELL), j1 = Math.floor((c.z + ez) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const kk = key(i, j);
      let arr = cells.get(kk); if (!arr) cells.set(kk, arr = []);
      arr.push(idx);
    }
  });
  const grid = { cells, key, stamp: new Int32Array(colliders.length), tick: 0, list: colliders };
  Object.defineProperty(colliders, 'grid', { value: grid, enumerable: false, writable: true });
  return grid;
}

const _near = [];
function queryGrid(grid, x0, z0, x1, z1) {
  _near.length = 0;
  const t = ++grid.tick;
  const i0 = Math.floor(x0 / CELL), i1 = Math.floor(x1 / CELL), j0 = Math.floor(z0 / CELL), j1 = Math.floor(z1 / CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const arr = grid.cells.get(grid.key(i, j));
    if (!arr) continue;
    for (const idx of arr) if (grid.stamp[idx] !== t) { grid.stamp[idx] = t; _near.push(grid.list[idx]); }
  }
  return _near;
}

// Separating-axis test: oriented car box vs axis-aligned box. Normal points from the obstacle toward the car.
function obbVsAabb(cx, cz, fx, fz, rx, rz, b) {
  const dx = cx - b.x, dz = cz - b.z;
  let best = Infinity, bnx = 0, bnz = 0;
  // axes: world X, world Z, car forward, car right
  for (let a = 0; a < 4; a++) {
    let ax, az;
    if (a === 0) { ax = 1; az = 0; } else if (a === 1) { ax = 0; az = 1; }
    else if (a === 2) { ax = fx; az = fz; } else { ax = rx; az = rz; }
    const rCar = CAR_HALF_L * Math.abs(fx * ax + fz * az) + CAR_HALF_W * Math.abs(rx * ax + rz * az);
    const rBox = b.hw * Math.abs(ax) + b.hd * Math.abs(az);
    const d = dx * ax + dz * az;
    const overlap = rCar + rBox - Math.abs(d);
    if (overlap <= 0) return null;
    if (overlap < best) { best = overlap; const sgn = d < 0 ? -1 : 1; bnx = ax * sgn; bnz = az * sgn; }
  }
  return { nx: bnx, nz: bnz, pen: best };
}

// Oriented car box vs circle. Normal points from the circle toward the car.
function obbVsCircle(cx, cz, fx, fz, rx, rz, c) {
  const dx = c.x - cx, dz = c.z - cz;
  const lx = dx * rx + dz * rz, lz = dx * fx + dz * fz; // circle centre in car local (right, forward)
  const qx = Math.max(-CAR_HALF_W, Math.min(CAR_HALF_W, lx));
  const qz = Math.max(-CAR_HALF_L, Math.min(CAR_HALF_L, lz));
  const inside = qx === lx && qz === lz;
  if (!inside) {
    const ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
    if (d >= c.r) return null;
    // push car away from circle: direction from circle centre to closest point, i.e. -(ex, ez) in local
    const nlx = -ex / d, nlz = -ez / d;
    return { nx: rx * nlx + fx * nlz, nz: rz * nlx + fz * nlz, pen: c.r - d };
  }
  // circle centre inside the car box: push out along the shallowest local axis
  const px = CAR_HALF_W - Math.abs(lx), pz = CAR_HALF_L - Math.abs(lz);
  let nlx = 0, nlz = 0, pen;
  if (px < pz) { nlx = -(Math.sign(lx) || 1); pen = px + c.r; } else { nlz = -(Math.sign(lz) || 1); pen = pz + c.r; }
  return { nx: rx * nlx + fx * nlz, nz: rz * nlx + fz * nlz, pen };
}
