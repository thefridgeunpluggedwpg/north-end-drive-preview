import * as THREE from 'three';
import { buildSUV } from './car.js';
import { skyTexture, radialSprite, plateTexture } from './textures.js';
import { buildBlock, LAYOUT } from './block.js';
import { buildGrid } from './vehicle.js';
import { initJolt, JoltWorld, JoltVehicle, TUNE } from './jolt-vehicle.js';
import { init as initRecast } from '../vendor/recast/recast-navigation.mjs';
import { ChaseCamera } from './chase.js';
import { feel, mountFeel } from './feel.js';
import { applyPolish } from './polish.js';
import { buildNeighbourhood } from './neighbourhood.js';

const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const savedQ = (() => { try { return localStorage.getItem('ned-quality'); } catch { return null; } })();
let quality = params.get('q') || savedQ || (isTouch || Math.min(innerWidth, innerHeight) < 500 ? 'low' : 'high');
const low = quality === 'low';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
const BASE_PR = low ? Math.min(devicePixelRatio, 1.0) : Math.min(devicePixelRatio, 1.25);
let pixelRatio = BASE_PR;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // softens the stair-stepped shadow edges
renderer.shadowMap.autoUpdate = false; // static shadows redrawn only when something moves
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const sky = skyTexture();
scene.environment = pmrem.fromEquirectangular(sky).texture;
scene.environmentIntensity = 0.85;
scene.background = sky;
scene.fog = new THREE.Fog(0xd8c2a6, low ? 70 : 100, low ? 210 : 280);
const camera = new THREE.PerspectiveCamera(innerHeight > innerWidth ? 68 : 55, innerWidth / innerHeight, 0.1, 600);

// late-afternoon sun, low and warm
const sun = new THREE.DirectionalLight(0xffc890, 3.4);
sun.position.set(-45, 30, 22); sun.castShadow = true;
const SM = low ? 1024 : 1536;
sun.shadow.mapSize.set(SM, SM);
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 160 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.035;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0x8ea9d0, 0x5a4a38, 0.75));

const block = buildBlock(scene, { seed: Number(params.get('seed')) || 1907, quality });
const hood = buildNeighbourhood(scene, block, { seed: Number(params.get('seed')) || 1907, quality });

const materials = {
  paint: new THREE.MeshPhysicalMaterial({ color: 0xbcc1c6, metalness: 0.62, roughness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.06 }),
  well: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.95 }),
  plastic: new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.7 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd8dcde, metalness: 1.0, roughness: 0.18 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x1b262c, metalness: 0.0, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide, envMapIntensity: 1.6 }),
  headlamp: new THREE.MeshStandardMaterial({ color: 0xe8f0f4, metalness: 0.0, roughness: 0.02, envMapIntensity: 1.2, transparent: true, opacity: 0.16, depthWrite: false }),
  lampHousing: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.3 }),
  projector: new THREE.MeshStandardMaterial({ color: 0xf4f7fa, metalness: 0.2, roughness: 0.1, emissive: 0xdfe8f0, emissiveIntensity: 0.9 }),
  reverseLamp: new THREE.MeshStandardMaterial({ color: 0xe4e8ea, roughness: 0.12 }),
  plate: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5 }),
  taillamp: new THREE.MeshStandardMaterial({ color: 0x8e1216, metalness: 0.1, roughness: 0.15 }),
  amber: new THREE.MeshStandardMaterial({ color: 0xd97a1c, roughness: 0.2 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x151516, roughness: 0.9 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xb0b4b8, metalness: 0.9, roughness: 0.3 }),
};
const carModel = buildSUV(materials, low ? 'low' : 'high');
scene.add(carModel);
// soft headlight halos (replaces the bloom glow; two additive sprites, no post pass)
{
  const haloTex = radialSprite('rgba(235,244,255,0.85)', 'rgba(235,244,255,0)');
  for (const sx of [-1, 1]) {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false }));
    halo.scale.set(0.62, 0.42, 1);
    halo.position.set(sx * 0.72, 0.855, 2.42);
    carModel.add(halo);
  }
}
await initJolt();
const joltWorld = new JoltWorld();
const vehicle = new JoltVehicle(carModel, joltWorld);
initRecast().then(() => { window.__recastReady = true; }).catch((e) => console.warn('Recast check failed', e)); // vendored for future traffic/police AI only
const chase = new ChaseCamera(camera);

// contact shadow blob under the car
const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.4), new THREE.MeshBasicMaterial({ map: radialSprite('rgba(0,0,0,0.5)'), transparent: true, depthWrite: false }));
blob.rotation.x = -Math.PI / 2; blob.position.y = 0.015; scene.add(blob);

// drift feedback: a small pool of soft smoke puffs dropped behind the rear tyres while sliding (cheap: 28 sprites)
const SMOKE_N = low ? 16 : 28;
const smokeTex = radialSprite('rgba(226,222,214,0.55)', 'rgba(226,222,214,0)');
const smoke = [];
for (let i = 0; i < SMOKE_N; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0, fog: false }));
  sp.visible = false; scene.add(sp);
  smoke.push({ sp, life: 0, max: 1, size: 1 });
}
let smokeIdx = 0, smokeTimer = 0;
function puffSmoke(x, z) {
  const p = smoke[smokeIdx]; smokeIdx = (smokeIdx + 1) % SMOKE_N;
  p.life = p.max = 0.75 + Math.random() * 0.35; p.size = 0.7 + Math.random() * 0.4;
  p.sp.position.set(x + (Math.random() - 0.5) * 0.3, 0.35, z + (Math.random() - 0.5) * 0.3);
  p.sp.visible = true;
}
function updateSmoke(dt) {
  const slip = Math.abs(vehicle.slip || 0);
  const sliding = slip > 0.14 && Math.abs(vehicle.speed) > 5;
  if (sliding) {
    smokeTimer -= dt;
    if (smokeTimer <= 0) {
      smokeTimer = 0.045;
      const f = vehicle.forward, rx = f[1], rz = -f[0];
      for (const side of [-1, 1]) puffSmoke(vehicle.x - f[0] * 1.45 + rx * side * 0.8, vehicle.z - f[1] * 1.45 + rz * side * 0.8);
    }
  }
  for (const p of smoke) {
    if (!p.sp.visible) continue;
    p.life -= dt;
    if (p.life <= 0) { p.sp.visible = false; continue; }
    const t = 1 - p.life / p.max;
    const sc = p.size * (1 + t * 2.2);
    p.sp.scale.set(sc, sc, 1);
    p.sp.position.y = 0.35 + t * 0.6;
    p.sp.material.opacity = 0.55 * (1 - t) * Math.min(1, t * 6);
  }
}

// rendering polish pass (visual only)
const polish = applyPolish({ renderer, scene, camera, block, carModel, low, sun });
let polishPR = -1;
function renderFrame() {
  const pr = renderer.getPixelRatio();
  polishPR = pr;
  polish.render();
}

// ---------- input ----------
const keys = new Set();
const touch = { steer: 0, throttle: 0, brake: 0, drift: 0 };
addEventListener('keydown', (e) => {
  if (feel.open) {
    if (e.code === 'Space' && e.target.tagName !== 'BUTTON') e.preventDefault();
    return;
  }
  keys.add(e.code);
  if (e.code === 'KeyR') resetCar();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const touchUI = document.getElementById('touch');
if (isTouch || params.get('touch') === '1') { touchUI.hidden = false; document.body.classList.add('is-touch'); }
// analog thumbstick: the cap follows the thumb inside the round pad; horizontal deflection steers
const stick = document.getElementById('stick'), stickCap = document.getElementById('stick-cap');
let stickPointer = null;
const STICK_DEADZONE = 0.06, STICK_FULL = 0.85; // full lock reached before the rim
function stickMove(e) {
  const rect = stick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const radius = rect.width * 0.30; // cap travel radius inside the bezel
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const d = Math.hypot(dx, dy);
  if (d > radius) { dx *= radius / d; dy *= radius / d; }
  stickCap.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  let nx = dx / radius; // -1..1
  const mag = Math.abs(nx);
  let v = mag <= STICK_DEADZONE ? 0 : (mag - STICK_DEADZONE) / (STICK_FULL - STICK_DEADZONE);
  v = Math.min(1, v); // linear response outside the small centre deadzone
  touch.steer = Math.sign(nx) * v;
  stick.classList.toggle('active', true);
}
stick.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  stickPointer = e.pointerId;
  try { stick.setPointerCapture(e.pointerId); } catch {}
  stickCap.classList.remove('snap');
  stickMove(e);
});
stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickPointer) stickMove(e); });
const stickRelease = (e) => {
  if (e.pointerId !== stickPointer) return;
  stickPointer = null; touch.steer = 0;
  stickCap.classList.add('snap');
  stickCap.style.transform = 'translate(0px, 0px)';
  stick.classList.remove('active');
};
stick.addEventListener('pointerup', stickRelease); stick.addEventListener('pointercancel', stickRelease); stick.addEventListener('lostpointercapture', stickRelease);
const pedalReleases = [];
for (const [id, key] of [['gas', 'throttle'], ['brake', 'brake'], ['drift', 'drift']]) {
  const el = document.getElementById(id);
  const analog = key !== 'drift';
  const label = el.querySelector('span');
  const original = label ? label.textContent : '';
  let pointer = null, rect = null;
  const set = (e) => {
    if (!analog) { touch[key] = 1; return; }
    const r = rect || el.getBoundingClientRect();
    // Bottom of the pedal is a light press; the top is full pressure.
    const p = THREE.MathUtils.clamp((r.bottom - e.clientY) / Math.max(1, r.height), 0, 1);
    const amount = 0.15 + 0.85 * THREE.MathUtils.clamp((p - 0.08) / 0.80, 0, 1);
    touch[key] = amount;
    show(amount);
  };
  const show = (n) => {
    if (!analog) return;
    el.style.setProperty('--pressure', n.toFixed(3));
    label.textContent = pointer !== null ? Math.round(n * 100) + '%' : original;
  };
  const release = () => {
    pointer = null; rect = null; el.classList.remove('down'); touch[key] = 0; show(0);
  };
  pedalReleases.push(release);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (feel.open || pointer !== null) return;
    pointer = e.pointerId;
    rect = el.getBoundingClientRect();
    el.classList.add('down');
    set(e);
    try { el.setPointerCapture(e.pointerId); } catch {}
  });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === pointer && analog) set(e); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    el.addEventListener(type, (e) => { if (e.pointerId === pointer) release(); });
  }
}
function clearControls() {
  keys.clear();
  pedalReleases.forEach(release => release());
  stickPointer = null; touch.steer = 0;
  stickCap.style.transform = 'translate(0px, 0px)';
  stick.classList.remove('active');
}
addEventListener('blur', clearControls);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearControls(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());

let keySteer = 0, keyThrottle = 0, keyBrake = 0;
function readInput(dt = 1 / 60) {
  let steer = 0, throttle = 0, brake = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) steer -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) steer += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) throttle = 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) brake = 1;
  // Keyboard only: smooth ramp (about 0.2 s to full lock at the default steering speed,
  // quicker back to centre). Touch and thumbstick stay linear and direct.
  if (stickPointer !== null || touch.steer) { steer = touch.steer; keySteer = steer; }
  else {
    const ss = Math.min(2.5, Math.max(0.4, TUNE.steerRate / 3.6)); // follows the Feel steering speed
    const releasing = steer === 0 || steer * keySteer < 0;
    const rate = (releasing ? 20.0 : 12.0) * ss; // ~0.2 s in, ~0.13 s back to centre
    keySteer += (steer - keySteer) * (1 - Math.exp(-rate * (dt || 0)));
    if (steer === 0 && Math.abs(keySteer) < 0.01) keySteer = 0;
    steer = keySteer;
  }
  { // keyboard throttle / brake ramp; releasing drops immediately
    const k = 1 - Math.exp(-14.0 * (dt || 0));
    keyThrottle = throttle > keyThrottle ? keyThrottle + (throttle - keyThrottle) * k : throttle;
    keyBrake = brake > keyBrake ? keyBrake + (brake - keyBrake) * k : brake;
    throttle = keyThrottle; brake = keyBrake;
  }
  throttle = Math.max(throttle, touch.throttle); brake = Math.max(brake, touch.brake);
  const drift = (keys.has('Space') || touch.drift) ? 1 : 0;
  if (autopilot.override) return autopilot.override;
  if (autopilot.active) return autopilot.input;
  return { steer, throttle, brake, drift };
}

const colliders = block.colliders;
// world boundary: keep the car on the drivable area loosely (outer grass edge)
const BX = LAYOUT.boundX, BZ = LAYOUT.boundZ;
colliders.push({ type: 'box', kind: 'perimeter', x: 0, z: BZ, hw: BX + 2, hd: 1 }, { type: 'box', kind: 'perimeter', x: 0, z: -BZ, hw: BX + 2, hd: 1 }, { type: 'box', kind: 'perimeter', x: BX, z: 0, hw: 1, hd: BZ + 2 }, { type: 'box', kind: 'perimeter', x: -BX, z: 0, hw: 1, hd: BZ + 2 });
// keep every driving surface clear: clip collider parts that spill onto roads, intersections or back lanes
{
  const L = LAYOUT;
  const END_Z = L.outerCrossZ + L.crossHalf + 14, END_X = L.sideX + 46;
  const roads = [];
  for (const xc of [-L.sideX, 0, L.sideX]) roads.push({ x0: xc - L.roadHalf, x1: xc + L.roadHalf, z0: -END_Z, z1: END_Z });
  for (const zc of [-L.outerCrossZ, -L.crossZ, L.crossZ, L.outerCrossZ]) roads.push({ x0: -END_X, x1: END_X, z0: zc - L.crossHalf, z1: zc + L.crossHalf });
  for (const lx of [-L.sideX - L.laneX, -L.laneX, L.laneX, L.sideX + L.laneX]) roads.push({ x0: lx - L.laneHalf, x1: lx + L.laneHalf, z0: -(END_Z - 6), z1: END_Z - 6 });
  const out = [];
  for (const c of colliders) {
    if (c.kind === 'perimeter') { out.push(c); continue; }
    if (c.type === 'circle') {
      // bins / small props sitting on a lane edge: drop the collider if it stands on the driving surface
      const onRoad = roads.some(r => c.x > r.x0 - c.r * 0.5 && c.x < r.x1 + c.r * 0.5 && c.z > r.z0 && c.z < r.z1);
      if (!onRoad) out.push(c);
      continue;
    }
    let pieces = [{ x0: c.x - c.hw, x1: c.x + c.hw, z0: c.z - c.hd, z1: c.z + c.hd }];
    for (const r of roads) {
      const next = [];
      for (const b of pieces) {
        if (b.x0 >= r.x1 || b.x1 <= r.x0 || b.z0 >= r.z1 || b.z1 <= r.z0) { next.push(b); continue; }
        if (b.x0 < r.x0) next.push({ ...b, x1: r.x0 });
        if (b.x1 > r.x1) next.push({ ...b, x0: r.x1 });
        const ix0 = Math.max(b.x0, r.x0), ix1 = Math.min(b.x1, r.x1);
        if (b.z0 < r.z0) next.push({ x0: ix0, x1: ix1, z0: b.z0, z1: r.z0 });
        if (b.z1 > r.z1) next.push({ x0: ix0, x1: ix1, z0: r.z1, z1: b.z1 });
      }
      pieces = next;
    }
    for (const b of pieces) {
      if (b.x1 - b.x0 < 0.05 || b.z1 - b.z0 < 0.05) continue;
      out.push({ ...c, x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, hw: (b.x1 - b.x0) / 2, hd: (b.z1 - b.z0) / 2 });
    }
  }
  colliders.length = 0;
  colliders.push(...out);
}
joltWorld.addColliders(colliders); // static Jolt bodies replace the old collision code
window.joltWorld = joltWorld;

function resetCar() { vehicle.reset(2.2, -44, 0); chase.snap(vehicle.view); shadowDirty = true; }
document.getElementById('reset').addEventListener('click', (e) => { resetCar(); e.currentTarget.blur(); });
const qBtn = document.getElementById('quality');
qBtn.textContent = 'Detail: ' + (low ? 'low' : 'high');
qBtn.addEventListener('click', () => {
  const next = low ? 'high' : 'low';
  try { localStorage.setItem('ned-quality', next); } catch {}
  const u = new URL(location.href); u.searchParams.set('q', next); location.href = u.toString();
});

// ---------- autopilot: scripted loop around the block, same every run ----------
const route = [
  [2.2, -44], [2.2, 40], [2.2, 56], [6, 63.5], [14, 64.5], [33, 64.5], [37, 60], [37, 40], [37, 0], [37, -40], [37, -60],
  [33, -64.5], [14, -64.5], [6, -63.5], [2.2, -56], [2.2, -44],
];
const autopilot = { active: params.get('auto') === '1', input: { steer: 0, throttle: 0, brake: 0 }, idx: 1, log: [], done: false, time: 0 };
function autopilotStep(dt) {
  if (!autopilot.active || autopilot.done) return;
  autopilot.time += dt;
  const tgt = route[autopilot.idx];
  const dx = tgt[0] - vehicle.x, dz = tgt[1] - vehicle.z;
  if (Math.hypot(dx, dz) < 5.0) {
    autopilot.idx++;
    if (autopilot.idx >= route.length) { autopilot.done = true; autopilot.input = { steer: 0, throttle: 0, brake: 1 }; return; }
  }
  const t = route[Math.min(autopilot.idx, route.length - 1)];
  const want = Math.atan2(t[0] - vehicle.x, t[1] - vehicle.z);
  let err = want - vehicle.heading;
  while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
  const steer = THREE.MathUtils.clamp(-err * 1.6, -1, 1);
  const turning = Math.abs(err) > 0.35;
  const cruise = turning ? 6.0 : 11.0;
  autopilot.input = { steer, throttle: vehicle.speed < cruise ? 1 : 0, brake: vehicle.speed > cruise + 1.5 ? 0.6 : 0 };
}

// ---------- review cameras ----------
const fixedCams = {
  chase: null,
  street: { pos: [3.0, 2.4, -34], look: [-2, 2.2, 0] },
  suv: { pos: [5.4, 1.9, -38.6], look: [2.2, 0.9, -44] },
  reverse: { pos: [-3.0, 2.6, 30], look: [2, 2, 0] },
  top: { pos: [0, 150, 0.1], look: [0, 0, 0] },
};
const fixed = params.get('cam');

// clay check
if (params.get('clay') === '1') {
  const cm = new THREE.MeshStandardMaterial({ color: 0xb8b4ae, roughness: 0.85 });
  scene.traverse(o => { if ((o.isMesh || o.isInstancedMesh) && o !== blob) o.material = cm; });
  scene.background = new THREE.Color(0x8f9aa6);
}

// ---------- loop ----------
let lastFrameTime = performance.now();
let shadowDirty = true, lastShadowPos = new THREE.Vector3(999, 0, 999);
let fpsAcc = 0, fpsN = 0, govTimer = 0;
const speedEl = document.getElementById('speed');
const fpsEl = document.getElementById('fps');
const showFps = params.get('fps') === '1';
if (showFps) fpsEl.hidden = false;
let shadowRedraws = 0;
const stats = { frames: 0, fps: 0, minFps: 999, collisions: 0 };
let prevHit = 0;

resetCar();
function frame(forcedDt, draw = true) {
  const now = performance.now();
  let dt = forcedDt ?? Math.max(0, (now - lastFrameTime) / 1000);
  if (forcedDt === undefined) {
    lastFrameTime = now;
    // A suspended tab or phone should resume without jumping; ordinary slow frames keep real time.
    if (document.hidden) dt = 0; else dt = Math.min(dt, 0.25);
  }
  if (feel.open) dt = 0;
  if (dt > 0) {
    autopilotStep(dt);
    const input = readInput(dt);
    vehicle.update(dt, input); // fixed 1/60 s Jolt steps inside
  }

  if (fixed && fixedCams[fixed]) {
    camera.position.set(...fixedCams[fixed].pos); camera.lookAt(...fixedCams[fixed].look);
  } else {
    chase.update(dt, vehicle.view, block.occluders);
  }
  if (vehicle.hit && !prevHit) stats.collisions++;
  prevHit = vehicle.hit; vehicle.hit = 0;

  blob.position.set(vehicle.view.x, 0.015, vehicle.view.z); blob.rotation.z = -vehicle.view.heading;
  updateSmoke(dt);

  // speed-based FOV: widens up to +10 deg at top speed for a sense of pace
  if (!(fixed && fixedCams[fixed])) {
    const base = innerHeight > innerWidth ? 68 : 55;
    const t = Math.min(1, Math.abs(vehicle.speed) / 34);
    const wantFov = base + (feel.isStable() ? 0 : 10) * t * t * (3 - 2 * t);
    fovNow += (wantFov - fovNow) * (1 - Math.exp(-3.5 * dt));
    if (Math.abs(camera.fov - fovNow) > 0.02) { camera.fov = fovNow; camera.updateProjectionMatrix(); }
  }

  // sun shadow frustum follows the car; redraw static shadows only when the car moved enough
  if (vehicle.model.position.distanceTo(lastShadowPos) > (low ? 0.35 : 0.2)) {
    sun.position.set(vehicle.x - 45, 30, vehicle.z + 22); sun.target.position.set(vehicle.x, 0, vehicle.z);
    shadowDirty = true; lastShadowPos.copy(vehicle.model.position);
  }
  if (shadowDirty) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; shadowRedraws++; }

  if (draw) renderFrame();

  // frame rate + resolution governor
  stats.frames++;
  fpsAcc += dt; fpsN++; govTimer += dt;
  if (fpsAcc >= 0.5) {
    stats.fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    if (showFps) fpsEl.textContent = `${Math.round(stats.fps)} fps · ${quality} · pr ${pixelRatio.toFixed(2)}`;
    if (stats.frames > 60) stats.minFps = Math.min(stats.minFps, stats.fps);
  }
  if (govTimer > 2) {
    govTimer = 0;
    if (stats.fps < 27 && pixelRatio > 0.6) { pixelRatio = Math.max(0.6, pixelRatio - 0.15); renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight); }
    else if (stats.fps > 55 && pixelRatio < BASE_PR) { pixelRatio = Math.min(BASE_PR, pixelRatio + 0.1); renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight); }
  }
  speedEl.textContent = String(Math.round(Math.abs(vehicle.speed) * 3.6));
}
renderer.setAnimationLoop(() => { if (!window.__manual) frame(); });
// deterministic stepping for automated tests: window.sim(seconds, input)
window.sim = (seconds, input = null, step = 1 / 60) => { autopilot.override = input; window.__manual = true; const n = Math.round(seconds / step); for (let i = 0; i < n; i++) frame(step, false); };
window.draw = () => { renderer.shadowMap.needsUpdate = true; renderFrame(); };


// ---------- full screen toggle (same riveted tag as Reset/Detail) ----------
const fsBtn = document.getElementById('fullscreen');
const fsNote = document.getElementById('fsnote');
const fsRoot = document.documentElement;
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
const fsRequest = fsRoot.requestFullscreen || fsRoot.webkitRequestFullscreen;
const fsExit = document.exitFullscreen || document.webkitExitFullscreen;
const fsSupported = typeof fsRequest === 'function' && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled ?? true);
let fsNoteTimer = 0;
function showFsNote(msg) {
  clearTimeout(fsNoteTimer);
  fsNote.textContent = msg; fsNote.hidden = false; fsNote.classList.remove('fade');
  fsNoteTimer = setTimeout(() => { fsNote.classList.add('fade'); fsNoteTimer = setTimeout(() => { fsNote.hidden = true; }, 450); }, 2600);
}
function syncFsButton() {
  const on = !!fsElement();
  fsBtn.textContent = on ? 'Exit full' : 'Full screen';
  fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  fsBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
}
if (!fsSupported) {
  // e.g. iPhone Safari tabs: no element Fullscreen API. Keep the tag, explain on tap, offer Add to Home Screen.
  fsBtn.classList.add('fs-unsupported');
}
fsBtn.addEventListener('click', (e) => {
  e.currentTarget.blur();
  try {
    if (fsElement()) {
      if (typeof fsExit === 'function') { const r = fsExit.call(document); if (r && r.then) r.then(syncFsSoon, () => {}); else syncFsSoon();
      }
      return;
    }
    if (!fsSupported) {
      const standalone = navigator.standalone === true || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
      showFsNote(standalone ? 'Already running full screen.' : 'Full screen isn\u2019t available in this browser. Add to Home Screen to play without browser bars.');
      return;
    }
    const r = fsRequest.call(fsRoot, { navigationUI: 'hide' });
    if (r && r.then) r.then(syncFsSoon, () => showFsNote('Full screen was blocked by the browser.')); else syncFsSoon();
  } catch {
    showFsNote('Full screen isn\u2019t available in this browser.');
  }
});
// some browsers fire fullscreenchange before fullscreenElement updates: sync now and again shortly after
function syncFsSoon() { syncFsButton(); scheduleResize(); setTimeout(() => { syncFsButton(); onResize(); }, 120); setTimeout(syncFsButton, 400); }
document.addEventListener('fullscreenchange', syncFsSoon);
document.addEventListener('webkitfullscreenchange', syncFsSoon);
document.addEventListener('fullscreenerror', () => showFsNote('Full screen was blocked by the browser.'));
document.addEventListener('webkitfullscreenerror', () => showFsNote('Full screen was blocked by the browser.'));
syncFsButton();

let fovNow = innerHeight > innerWidth ? 68 : 55;
function onResize() {
  const portrait = innerHeight > innerWidth;
  camera.aspect = innerWidth / innerHeight;
  fovNow = portrait ? 68 : 55;
  camera.fov = fovNow;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', onResize); onResize();
// fullscreen / orientation changes can settle a frame or two late on phones: resize now and again shortly after
let resizeTimers = [];
function scheduleResize() {
  onResize();
  resizeTimers.forEach(clearTimeout);
  resizeTimers = [60, 250, 600].map((t) => setTimeout(onResize, t));
}
addEventListener('orientationchange', scheduleResize);
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', scheduleResize);
if (window.visualViewport) visualViewport.addEventListener('resize', onResize);

mountFeel((open) => { clearControls(); if (!open) lastFrameTime = performance.now(); });
document.addEventListener('visibilitychange', () => { lastFrameTime = performance.now(); });
Object.defineProperties(window, { pixelRatio: { get: () => pixelRatio }, shadowRedraws: { get: () => shadowRedraws } });
Object.assign(window, { renderer, scene, camera, vehicle, block, hood, chase, autopilot, stats, resetCar, quality });
document.getElementById('loading').hidden = true; window.__ready = true;
