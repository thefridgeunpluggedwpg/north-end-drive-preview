// Chase camera: follows the presented car pose, frame-rate independent smoothing, pulls in when blocked.
// Sports tune: closer, lower, snappier follow (less boaty lag).
import * as THREE from 'three';

const _want = new THREE.Vector3(), _from = new THREE.Vector3(), _goal = new THREE.Vector3(), _lookGoal = new THREE.Vector3();

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.dist = 6.6; this.height = 2.55; this.lookAhead = 5.2; this.lookHeight = 1.05;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.yaw = 0; this.initialised = false;
    this.pull = 1; this.shake = 0; this.shakeT = 0;
  }
  snap(v) { this.initialised = false; this.update(1 / 60, v, []); }
  update(dt, v, occluders) {
    const targetYaw = v.heading;
    if (!this.initialised) this.yaw = targetYaw;
    let d = targetYaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * (1 - Math.exp(-7.5 * dt));
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const speedPull = Math.min(1.4, Math.abs(v.speed) * 0.045);
    const want = _want.set(v.x - fx * (this.dist + speedPull), this.height, v.z - fz * (this.dist + speedPull));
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
    const goal = _goal.copy(from).lerp(want, this.pull);
    goal.y = Math.max(goal.y, 0.6);
    const lookGoal = _lookGoal.set(v.x + Math.sin(v.heading) * this.lookAhead * 0.6, this.lookHeight, v.z + Math.cos(v.heading) * this.lookAhead * 0.6);
    if (!this.initialised) { this.pos.copy(goal); this.look.copy(lookGoal); this.initialised = true; }
    const kp = 1 - Math.exp(-15 * dt), kl = 1 - Math.exp(-18 * dt);
    this.pos.lerp(goal, kp);
    this.look.lerp(lookGoal, kl);
    this.camera.position.copy(this.pos);
    // subtle bump on impact: short decaying shake, stronger for harder hits
    if (v.hit > 0) this.shake = Math.max(this.shake, 0.05 + 0.13 * v.hit);
    if (this.shake > 0.002) {
      this.shakeT += dt;
      const a = this.shake * Math.exp(-this.shakeT * 9);
      this.camera.position.x += Math.sin(this.shakeT * 70) * a;
      this.camera.position.y += Math.sin(this.shakeT * 53 + 1.3) * a * 0.7;
      this.shake = a;
    } else { this.shake = 0; this.shakeT = 0; }
    this.camera.lookAt(this.look);
  }
}
