// Jolt preview: real rigid-body car. WheeledVehicleController, 4 wheels, suspension, tyre curves,
// AWD with front + rear differentials, anti-roll bars. World colliders are static Jolt bodies.
import * as THREE from 'three';
import Jolt from '../vendor/jolt/jolt-physics.wasm.js';

export const TUNE = {
  steerRate: 3.6,        // steering speed: how fast the wheels turn toward the stick
  maxSteerDeg: 34,       // max front-wheel angle at low speed
  topFrac: 0.30,         // share of max steer left at top speed
  grip: 1.6,             // tyre friction multiplier
  suspStiffness: 45000,  // N/m per wheel
  suspDamping: 4500,     // N s/m per wheel
  comHeight: 0.45,       // centre of mass height above ground, m
  engineTorque: 650,     // N m
  rollScale: 1,
  maxSpeed: 36,
};

const STEER_SIGN = 1; // checked in tests
const FIXED = 1 / 60, SUBSTEPS = 3;
const MASS = 1900, WHEEL_R = 0.368, HALF_TRACK = 0.845, FRONT_Z = 1.36, REAR_Z = -1.34;
const BODY_BOTTOM = 0.42, BODY_TOP = 1.62;
const STATIC = 0, MOVING = 1;

let J = null; if (typeof window !== "undefined") window.__getJolt = () => J;
export async function initJolt() {
  if (!J) J = await Jolt();
  return J;
}

const HEIGHT = { house: 6.5, garage: 3.2, fence: 1.5, tree: 5, pole: 7, bin: 1.1, hydrant: 0.8, perimeter: 4 };

export class JoltWorld {
  constructor() {
    const s = new J.JoltSettings();
    s.mMaxBodies = 4096;
    const bp = new J.BroadPhaseLayerInterfaceTable(2, 2);
    bp.MapObjectToBroadPhaseLayer(STATIC, new J.BroadPhaseLayer(0));
    bp.MapObjectToBroadPhaseLayer(MOVING, new J.BroadPhaseLayer(1));
    const op = new J.ObjectLayerPairFilterTable(2);
    op.EnableCollision(STATIC, MOVING); op.EnableCollision(MOVING, MOVING);
    s.mBroadPhaseLayerInterface = bp;
    s.mObjectLayerPairFilter = op;
    // Must use the same pair filter, otherwise nothing collides.
    s.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, op, 2);
    this.jolt = new J.JoltInterface(s);
    this.system = this.jolt.GetPhysicsSystem();
    this.bi = this.system.GetBodyInterface();
    this.system.SetGravity(new J.Vec3(0, -9.81, 0));
    this.count = 0;
    this.addBox(0, -1, 0, 400, 1, 500, 1.0); // ground, top at y = 0
  }
  addBox(x, y, z, hx, hy, hz, friction) {
    const shape = new J.BoxShapeSettings(new J.Vec3(hx, hy, hz), Math.min(0.04, hx, hy, hz)).Create().Get();
    const cs = new J.BodyCreationSettings(shape, new J.RVec3(x, y, z), J.Quat.prototype.sIdentity(), J.EMotionType_Static, STATIC);
    cs.mFriction = friction;
    this.bi.AddBody(this.bi.CreateBody(cs).GetID(), J.EActivation_DontActivate);
    J.destroy(cs); this.count++;
  }
  addCylinder(x, z, r, h) {
    const shape = new J.CylinderShapeSettings(h / 2, r, Math.min(0.02, r / 2)).Create().Get();
    const cs = new J.BodyCreationSettings(shape, new J.RVec3(x, h / 2, z), J.Quat.prototype.sIdentity(), J.EMotionType_Static, STATIC);
    cs.mFriction = 0.3;
    this.bi.AddBody(this.bi.CreateBody(cs).GetID(), J.EActivation_DontActivate);
    J.destroy(cs); this.count++;
  }
  addColliders(colliders) {
    for (const c of colliders) {
      const h = HEIGHT[c.kind] ?? 3;
      if (c.type === 'circle') this.addCylinder(c.x, c.z, Math.max(0.08, c.r), h);
      else this.addBox(c.x, h / 2, c.z, Math.max(0.03, c.hw), h / 2, Math.max(0.03, c.hd), 0.25);
    }
    this.system.OptimizeBroadPhase();
  }
}

function curve(points) {
  const c = new J.LinearCurve();
  for (const [x, y] of points) c.AddPoint(x, y);
  c.Sort();
  return c;
}

export class JoltVehicle {
  constructor(model, world) {
    this.model = model;
    this.world = world;
    const bi = world.bi;
    const hy = (BODY_TOP - BODY_BOTTOM) / 2, cy = (BODY_TOP + BODY_BOTTOM) / 2;
    this.shapeCy = cy;
    const box = new J.BoxShapeSettings(new J.Vec3(1.0, hy, 2.4), 0.05);
    this.boxSettings = box;
    const cs = new J.BodyCreationSettings(this.makeShape(), new J.RVec3(0, 0, 0), J.Quat.prototype.sIdentity(), J.EMotionType_Dynamic, MOVING);
    cs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia;
    cs.mMassPropertiesOverride.mMass = MASS;
    cs.mMotionQuality = J.EMotionQuality_LinearCast;
    cs.mFriction = 0.3; cs.mRestitution = 0.05;
    cs.mLinearDamping = 0.02; cs.mAngularDamping = 0.6;
    cs.mAllowSleeping = false;
    this.body = bi.CreateBody(cs);
    this.id = this.body.GetID();
    bi.AddBody(this.id, J.EActivation_Activate);

    const vs = new J.VehicleConstraintSettings();
    vs.mForward = new J.Vec3(0, 0, 1); vs.mUp = new J.Vec3(0, 1, 0);
    vs.mMaxPitchRollAngle = Math.PI / 4;
    this.wheelSettings = [];
    for (const [x, z, front] of [[-HALF_TRACK, FRONT_Z, true], [HALF_TRACK, FRONT_Z, true], [-HALF_TRACK, REAR_Z, false], [HALF_TRACK, REAR_Z, false]]) {
      const w = new J.WheelSettingsWV();
      w.mPosition = new J.Vec3(x, 0.12, z);
      w.mSuspensionDirection = new J.Vec3(0, -1, 0);
      w.mSteeringAxis = new J.Vec3(0, 1, 0);
      w.mWheelUp = new J.Vec3(0, 1, 0);
      w.mWheelForward = new J.Vec3(0, 0, 1);
      w.mRadius = WHEEL_R; w.mWidth = 0.235;
      w.mSuspensionMinLength = 0.05; w.mSuspensionMaxLength = 0.45;
      w.mMaxSteerAngle = front ? THREE.MathUtils.degToRad(34) : 0;
      w.mMaxBrakeTorque = 3500;
      w.mMaxHandBrakeTorque = front ? 0 : 6000;
      w.mInertia = 1.1;
      const g0 = TUNE.grip;
      w.set_mLongitudinalFriction(curve([[0, 1.25 * g0], [0.08, 1.45 * g0], [1, 1.05 * g0]]));
      w.set_mLateralFriction(curve([[0, 0], [3, 1.35 * g0], [20, 1.1 * g0]]));
      vs.mWheels.push_back(w);
      this.wheelSettings.push(w);
    }
    this.bars = [];
    for (const [l, r, k] of [[0, 1, 2500], [2, 3, 2000]]) {
      const a = new J.VehicleAntiRollBar();
      a.mLeftWheel = l; a.mRightWheel = r; a.mStiffness = k;
      vs.mAntiRollBars.push_back(a); this.bars.push(a);
    }
    const ctl = new J.WheeledVehicleControllerSettings();
    this.ctlSettings = ctl;
    ctl.mEngine.mMaxTorque = TUNE.engineTorque;
    ctl.mEngine.mMinRPM = 800; ctl.mEngine.mMaxRPM = 6000;
    ctl.mTransmission.mShiftUpRPM = 5200;
    for (const [l, r] of [[0, 1], [2, 3]]) {
      const d = new J.VehicleDifferentialSettings();
      d.mLeftWheel = l; d.mRightWheel = r; d.mEngineTorqueRatio = 0.5;
      d.mLimitedSlipRatio = 1.4; // 4x4: a wheel that loses grip can't spin away all the torque
      ctl.mDifferentials.push_back(d);
    }
    vs.mController = ctl;
    this.constraint = new J.VehicleConstraint(this.body, vs);
    this.constraint.SetVehicleCollisionTester(new J.VehicleCollisionTesterRay(MOVING));
    world.system.AddConstraint(this.constraint);
    this.listener = new J.VehicleConstraintStepListener(this.constraint);
    world.system.AddStepListener(this.listener);
    this.controller = J.castObject(this.constraint.GetController(), J.WheeledVehicleController);

    this.x = 0; this.z = 0; this.y = 0; this.heading = 0;
    this.vx = 0; this.vz = 0; this.speed = 0;
    this.steer = 0; this.slip = 0; this.hit = 0; this.impact = 0;
    this.acc = 0; this.driftAmount = 0; this.throttleNow = 0;
    this.prevSpeed = 0; this.comApplied = null;
    this.wheelAngle = [0, 0, 0, 0];
    this.applyTune(true);
    this.reset(2.2, -44, 0);
  }
  makeShape() {
    const cy = this.shapeCy;
    const comY = TUNE.comHeight - cy; // relative to the box centre
    const off = new J.OffsetCenterOfMassShapeSettings(new J.Vec3(0, comY, 0), this.boxSettings);
    return off.Create().Get();
  }
  applyTune(force = false) {
    const T = TUNE;
    if (force || this.comApplied !== T.comHeight) {
      this.world.bi.SetShape(this.id, this.makeShape(), false, J.EActivation_Activate);
      this.comApplied = T.comHeight;
    }
    for (const w of this.wheelSettings) {
      const sp = w.mSuspensionSpring;
      sp.mMode = J.ESpringMode_StiffnessAndDamping;
      sp.mStiffness = T.suspStiffness;
      sp.mDamping = T.suspDamping;
    }
    this.ctlSettings.mEngine.mMaxTorque = T.engineTorque;
    this.setGrip(this.driftAmount);
  }
  setGrip(drift) {
    const g = TUNE.grip;
    const key = g + '|' + drift.toFixed(2);
    if (this.gripKey === key) return;
    this.gripKey = key;
    for (let i = 0; i < 4; i++) {
      const w = J.castObject(this.constraint.GetWheel(i), J.WheelWV).GetSettings();
      const rear = i >= 2;
      const lat = rear ? 1 - 0.75 * drift : 1; // Drift cuts rear sideways grip
      w.set_mLongitudinalFriction(curve([[0, 1.25 * g], [0.08, 1.45 * g], [1, 1.05 * g]]));
      w.set_mLateralFriction(curve([[0, 0], [3, 1.35 * g * lat], [20, 1.1 * g * lat]]));
    }
  }
  reset(x, z, heading) {
    const bi = this.world.bi;
    const q = new J.Quat(0, Math.sin(heading / 2), 0, Math.cos(heading / 2));
    bi.SetPositionAndRotation(this.id, new J.RVec3(x, 0.25, z), q, J.EActivation_Activate);
    bi.SetLinearAndAngularVelocity(this.id, new J.Vec3(0, 0, 0), new J.Vec3(0, 0, 0));
    for (let i = 0; i < 4; i++) this.constraint.GetWheel(i).SetAngularVelocity(0);
    J.destroy(q);
    this.steer = 0; this.acc = 0; this.driftAmount = 0; this.throttleNow = 0; this.prev = null;
    this.hit = 0; this.prevSpeed = 0;
    this.input = { steer: 0, throttle: 0, brake: 0, drift: 0 };
    // settle the suspension
    for (let i = 0; i < 30; i++) this.world.jolt.Step(FIXED, 1);
    this.readState();
    this.sync();
    this.interpolate(1);
  }
  savePrev() {
    const p = this.body.GetPosition(), q = this.body.GetRotation();
    this.prev = { x: p.GetX(), y: p.GetY(), z: p.GetZ(), q: [q.GetX(), q.GetY(), q.GetZ(), q.GetW()] };
  }
  view = { x: 0, z: 0, heading: 0, speed: 0, hit: 0 };
  interpolate(a) {
    if (!this.prev) return;
    const m = this.model;
    m.position.set(this.prev.x + (this.x - this.prev.x) * a, this.prev.y + (this.y - this.prev.y) * a, this.prev.z + (this.z - this.prev.z) * a);
    const qa = new THREE.Quaternion(...this.prev.q), qb = new THREE.Quaternion(...this.quat);
    m.quaternion.copy(qa.slerp(qb, a));
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion);
    this.view.x = m.position.x; this.view.z = m.position.z; this.view.heading = Math.atan2(f.x, f.z);
    this.view.speed = this.speed; this.view.hit = this.hit;
  }
  get forward() { return [Math.sin(this.heading), Math.cos(this.heading)]; }
  // Called once per rendered frame with the frame time; runs fixed 1/60 s Jolt steps.
  update(dt, input) {
    if (!(dt > 0)) return;
    this.input = input;
    this.acc += Math.min(dt, 0.25);
    let n = 0;
    while (this.acc >= FIXED - 1e-9 && n < 4) { this.savePrev(); this.step(FIXED); this.acc -= FIXED; n++; }
    if (this.acc > FIXED) this.acc = FIXED;
    this.readState();
    this.sync();
    this.interpolate(Math.min(1, this.acc / FIXED));
  }
  step(h) {
    const T = TUNE, input = this.input;
    this.applyTune();
    const v = this.body.GetLinearVelocity();
    const f = this.forward;
    const vf = v.GetX() * f[0] + v.GetZ() * f[1];
    const planar = Math.hypot(v.GetX(), v.GetZ());

    // steering: speed-sensitive max angle, steering speed sets how fast the wheels turn
    const sn = Math.min(1, planar / T.maxSpeed);
    const maxSteer = THREE.MathUtils.degToRad(T.maxSteerDeg) * (1 - (1 - T.topFrac) * Math.pow(sn, 0.7));
    const cmd = THREE.MathUtils.clamp(input.steer || 0, -1, 1);
    const target = -cmd * maxSteer; // steer +1 = right; Jolt positive angle turns left
    const rate = Math.abs(target) < Math.abs(this.steer) || target * this.steer < 0 ? T.steerRate * 2 : T.steerRate;
    this.steer += (target - this.steer) * (1 - Math.exp(-rate * h * 2.2));

    // throttle with optional build-up
    const wanted = THREE.MathUtils.clamp(input.throttle || 0, 0, 1);
    this.throttleNow = wanted;
    let forward = this.throttleNow, brake = 0;
    const b = THREE.MathUtils.clamp(input.brake || 0, 0, 1);
    if (b > 0) {
      if (vf > 0.4) brake = b;
      else forward = -b * 0.7; // reverse
    }
    if (forward > 0 && planar > T.maxSpeed) forward = 0;
    if (forward < 0 && vf < -8.5) forward = 0;

    const wantDrift = input.drift && vf > 4 ? 1 : 0;
    this.driftAmount += (wantDrift - this.driftAmount) * (1 - Math.exp(-(wantDrift ? 10 : 8) * h));
    if (this.driftAmount < 0.01) this.driftAmount = 0;
    this.setGrip(this.driftAmount);
    // rear handbrake: partial lock so the tail slides but the car keeps rolling
    const hand = input.drift && vf > 4 ? 0.85 : 0;

    // right input is a share of each front wheel's max steer angle
    const base = THREE.MathUtils.degToRad(T.maxSteerDeg);
    for (let i = 0; i < 2; i++) J.castObject(this.constraint.GetWheel(i), J.WheelWV).GetSettings().mMaxSteerAngle = base;
    this.controller.SetDriverInput(forward, THREE.MathUtils.clamp(this.steer / base, -1, 1) * STEER_SIGN, brake, hand);
    this.world.bi.ActivateBody(this.id);
    this.world.jolt.Step(h, SUBSTEPS);

    // collision feedback: sudden loss of speed
    const v2 = this.body.GetLinearVelocity();
    const sp2 = Math.hypot(v2.GetX(), v2.GetZ());
    const drop = planar - sp2;
    if (drop > 1.5 && !(brake > 0)) { this.hit = Math.max(this.hit, Math.min(1, drop / 10)); this.impact = drop; }
  }
  readState() {
    const p = this.body.GetPosition(), q = this.body.GetRotation(), v = this.body.GetLinearVelocity();
    this.x = p.GetX(); this.y = p.GetY(); this.z = p.GetZ();
    const qx = q.GetX(), qy = q.GetY(), qz = q.GetZ(), qw = q.GetW();
    this.quat = [qx, qy, qz, qw];
    // heading from the body's forward axis (+Z)
    const fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy);
    this.heading = Math.atan2(fx, fz);
    this.vx = v.GetX(); this.vz = v.GetZ();
    const f = this.forward;
    this.speed = this.vx * f[0] + this.vz * f[1];
    const lat = [-f[1], f[0]];
    this.slip = Math.atan2(this.vx * lat[0] + this.vz * lat[1], Math.max(0.5, Math.abs(this.speed)));
  }
  sync() {
    const [qx, qy, qz, qw] = this.quat || [0, 0, 0, 1];
    this.model.position.set(this.x, this.y, this.z);
    this.model.quaternion.set(qx, qy, qz, qw);
    const wheels = this.model.userData.wheels || [];
    const inv = this.model.quaternion.clone().invert();
    for (let i = 0; i < wheels.length && i < 4; i++) {
      const w = wheels[i];
      const m = this.constraint.GetWheelWorldTransform(i, new J.Vec3(1, 0, 0), new J.Vec3(0, 1, 0));
      const t = m.GetTranslation();
      const local = new THREE.Vector3(t.GetX() - this.x, t.GetY() - this.y, t.GetZ() - this.z).applyQuaternion(inv);
      w.pivot.position.set(local.x, local.y, local.z);
      const wheel = this.constraint.GetWheel(i);
      w.pivot.rotation.y = i < 2 ? this.steer : 0;
      this.wheelAngle[i] += wheel.GetAngularVelocity() * FIXED;
      w.spin.rotation.x = this.wheelAngle[i];
    }
  }
}
