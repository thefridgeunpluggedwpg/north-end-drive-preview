// Elevated chase camera. The camera rides with the car and turns with it unless the driver adds lag.
import * as THREE from 'three';
import { CAMERA } from './feel.js';

const _want = new THREE.Vector3(), _from = new THREE.Vector3(), _goal = new THREE.Vector3(), _lookGoal = new THREE.Vector3();

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.dist = 9.2; this.lookHeight = 0.65;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.yaw = 0; this.initialised = false;
    this.pull = 1; this.shake = 0; this.shakeT = 0;
    this.lastX = 0; this.lastZ = 0;
  }
  snap(v) { this.initialised = false; this.update(1 / 60, v, []); }
  update(dt, v, occluders) {
    const targetYaw = v.heading;
    if (!this.initialised || CAMERA.lag <= 0) this.yaw = targetYaw;
    else {
      let d = targetYaw - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      const rate = 30 * Math.pow(0.1, CAMERA.lag / 100); // 3 per second at maximum lag
      this.yaw += d * (1 - Math.exp(-rate * dt));
    }
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const portrait = this.camera.aspect < 1;
    const dist = this.dist + (portrait ? 0.8 : 0);
    // Keep the lens above the car: raising it also looks further down the road.
    const want = _want.set(v.x - fx * dist, CAMERA.height, v.z - fz * dist);
    let frac = 1;
    const from = _from.set(v.x, 1.4, v.z);
    for (let s = 0.12; s <= 1.0; s += 0.06) {
      const px = THREE.MathUtils.lerp(from.x, want.x, s), py = THREE.MathUtils.lerp(from.y, want.y, s), pz = THREE.MathUtils.lerp(from.z, want.z, s);
      for (const o of occluders) {
        if (Math.abs(px - o.x) < o.hw + 0.3 && Math.abs(pz - o.z) < o.hd + 0.3 && py < o.h + 0.3) { frac = Math.min(frac, Math.max(0.25, s - 0.06)); break; }
      }
      if (frac < 1) break;
    }
    this.pull += (frac - this.pull) * (1 - Math.exp(-(frac < this.pull ? 14 : 2.5) * dt));
    if (!this.initialised) this.pull = frac;
    const goal = _goal.copy(from).lerp(want, this.pull);
    goal.y = Math.max(goal.y, 0.6);
    const lookGoal = _lookGoal.set(v.x + fx * CAMERA.lookAhead, this.lookHeight, v.z + fz * CAMERA.lookAhead);

    if (!this.initialised) { this.pos.copy(goal); this.look.copy(lookGoal); this.initialised = true; }
    const t = CAMERA.follow / 100;
    if (t >= 1) {
      this.pos.copy(goal); this.look.copy(lookGoal);
    } else {
      // Carry the camera with a share of the car's movement, then ease toward the desired offset.
      const dx = v.x - this.lastX, dz = v.z - this.lastZ;
      this.pos.x += dx * t; this.pos.z += dz * t;
      this.look.x += dx * t; this.look.z += dz * t;
      const k = 1 - Math.exp(-(6 + 24 * t) * dt);
      this.pos.lerp(goal, k); this.look.lerp(lookGoal, k);
      if (CAMERA.lag <= 0) {
        // Position looseness must not twist the view away from the car's heading.
        // Keep the horizontal camera-to-look direction aligned with the car.
        const rx = this.look.x - this.pos.x, rz = this.look.z - this.pos.z;
        const along = Math.max(1, rx * fx + rz * fz);
        this.look.x = this.pos.x + fx * along;
        this.look.z = this.pos.z + fz * along;
      }
    }
    this.lastX = v.x; this.lastZ = v.z;
    this.camera.position.copy(this.pos);
    if (v.hit > 0 && !CAMERA.stable) this.shake = Math.max(this.shake, 0.05 + 0.13 * v.hit);
    if (this.shake > 0.002 && !CAMERA.stable) {
      this.shakeT += dt;
      const a = this.shake * Math.exp(-this.shakeT * 9);
      this.camera.position.x += Math.sin(this.shakeT * 70) * a;
      this.camera.position.y += Math.sin(this.shakeT * 53 + 1.3) * a * 0.7;
      this.shake = a;
    } else { this.shake = 0; this.shakeT = 0; }
    this.camera.lookAt(this.look);
  }
}
