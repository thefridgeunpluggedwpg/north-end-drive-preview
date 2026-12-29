import { TUNE } from './jolt-vehicle.js';

export const CAMERA = { height: 6.0, lookAhead: 6.5, follow: 100, lag: 0, stable: false };
const KEY = 'ned-jolt-preview-feel-v1';

// key, label, min, max, step, unit
const FIELDS = [
  ['steer', 'Steering speed', 1, 30, 0.1, ''],
  ['maxsteer', 'Max steer', 15, 50, 1, '°'],
  ['grip', 'Tire grip', 0.6, 3, 0.05, ''],
  ['susp', 'Suspension stiffness', 15000, 120000, 1000, ''],
  ['damp', 'Suspension damping', 1000, 12000, 100, ''],
  ['com', 'Centre of mass height', 0.2, 1.0, 0.01, ' m'],
  ['torque', 'Engine torque', 250, 1400, 10, ''],
  ['follow', 'Camera follow tightness', 0, 100, 1, '%'],
  ['lag', 'Camera rotation lag', 0, 100, 1, '%'],
  ['height', 'Camera height', 2.5, 10, 0.1, ' m'],
  ['look', 'Look-ahead distance', 2, 16, 0.5, ' m'],
];
const cam = { follow: 100, lag: 0, height: 6, look: 6.5 };
export const PRESETS = {
  'Planted 4x4': { note: 'Default. Firm suspension, low centre of mass, strong tyre grip: stays planted in quick lane changes.', top: 0.30, roll: 1, values: { ...cam, steer: 5, maxsteer: 34, grip: 2.0, susp: 55000, damp: 6000, com: 0.38, torque: 650 } },
  'Saints Row': { note: 'Quick, responsive and arcadey. Fast steering, strong engine, grip that still holds lane changes.', top: 0.5, roll: 1.2, values: { ...cam, steer: 11, maxsteer: 40, grip: 1.5, susp: 48000, damp: 4800, com: 0.45, torque: 850 } },
  GTA: { note: 'Heavier car: slower steering, softer suspension and more body lean.', top: 0.38, roll: 1.6, values: { ...cam, follow: 92, steer: 2.6, maxsteer: 36, grip: 1.35, susp: 30000, damp: 3200, com: 0.62, torque: 600 } },
  Arcade: { note: 'Very direct. Near-instant steering, big steering angle, very stiff and grippy.', top: 0.8, roll: 0.8, values: { ...cam, steer: 30, maxsteer: 42, grip: 2.1, susp: 80000, damp: 8000, com: 0.32, torque: 950 } },
};
const DEFAULT = 'Planted 4x4';

let state = { preset: DEFAULT, base: DEFAULT, values: { ...PRESETS[DEFAULT].values } };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s && PRESETS[s.base] && s.values) {
    const values = { ...PRESETS[s.base].values };
    for (const [k, , min, max] of FIELDS) {
      const n = s.values[k];
      if (typeof n === 'number' && Number.isFinite(n)) values[k] = Math.min(max, Math.max(min, n));
    }
    state = { preset: s.preset === 'Custom' ? 'Custom' : s.base, base: s.base, values };
  }
} catch {}

function apply() {
  const v = state.values, p = PRESETS[state.base];
  TUNE.steerRate = v.steer;
  TUNE.maxSteerDeg = v.maxsteer;
  TUNE.topFrac = p.top;
  TUNE.suspStiffness = v.susp;
  TUNE.suspDamping = v.damp;
  TUNE.comHeight = v.com;
  TUNE.engineTorque = v.torque;
  TUNE.grip = v.grip;
  TUNE.rollScale = p.roll;
  Object.assign(CAMERA, { height: v.height, lookAhead: v.look, follow: v.follow, lag: v.lag, stable: !!p.stable });
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} }
apply();

export const feel = { open: false, isStable: () => CAMERA.stable, throttle: () => 100, precise: () => false };
export function feelText() {
  const v = state.values;
  const name = state.preset === 'Custom' ? 'Custom/' + state.base : state.preset;
  return 'NED Jolt ' + name + ' | ' + FIELDS.map(([k]) => k + '=' + +v[k].toFixed(1)).join(' ');
}

export function mountFeel(onToggle = () => {}) {
  const gear = document.createElement('button');
  gear.id = 'feel-open'; gear.type = 'button';
  gear.setAttribute('aria-label', 'Feel settings');
  gear.setAttribute('aria-expanded', 'false');
  gear.setAttribute('aria-controls', 'feel');
  gear.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M13.5 2h5l.8 4.1 3.2 1.4 3.6-2.1 3.5 3.5-2.1 3.6 1.4 3.2 4.1.8v5l-4.1.8-1.4 3.2 2.1 3.6-3.5 3.5-3.6-2.1-3.2 1.4-.8 4.1h-5l-.8-4.1-3.2-1.4-3.6 2.1-3.5-3.5 2.1-3.6-1.4-3.2L-1 21.5"/></svg><span>Feel</span>';
  // Gear teeth: eight tapered teeth around a centre ring.
  let path = '';
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r = (i % 4 === 1 || i % 4 === 2) ? 14 : 10.5;
    path += (i ? 'L' : 'M') + (16 + Math.cos(a) * r).toFixed(2) + ' ' + (16 + Math.sin(a) * r).toFixed(2);
  }
  gear.querySelector('svg').innerHTML = '<path fill="currentColor" fill-rule="evenodd" d="' + path + 'Z M20 16a4 4 0 1 0-8 0 4 4 0 1 0 8 0Z"/>';
  document.getElementById('hud').appendChild(gear);

  const panel = document.createElement('section');
  panel.id = 'feel'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Driving feel');
  panel.innerHTML = '<i class="feel-screw s1"></i><i class="feel-screw s2"></i><i class="feel-screw s3"></i><i class="feel-screw s4"></i>' +
    '<header><div><h2>Driving feel</h2><span id="feel-state"></span></div><button type="button" id="feel-close">Back to road</button></header>' +
    '<div class="feel-body"><div class="feel-side"><div class="feel-presets"></div><p id="feel-note"></p><p class="feel-pedhelp">Pedals: slide your thumb up for more, down for less.</p></div>' +
    '<div class="feel-sliders">' + FIELDS.map(([k, label, min, max, step]) =>
      '<label class="feel-row' + (k === 'height' ? ' feel-cam' : '') + '"><span>' + label + '</span><output id="feel-out-' + k + '"></output><input type="range" id="feel-' + k + '" min="' + min + '" max="' + max + '" step="' + step + '" aria-label="' + label + '"></label>').join('') +
    '</div></div><footer><span class="feel-saved">Paused · saved on this device</span><button type="button" id="feel-copy">Copy settings</button></footer>' +
    '<textarea id="feel-text" readonly hidden aria-label="Settings to copy"></textarea>';
  document.body.appendChild(panel);
  const presets = panel.querySelector('.feel-presets');
  for (const name of Object.keys(PRESETS)) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = name; b.dataset.preset = name;
    b.addEventListener('click', () => {
      // Keep the driver's camera framing when trying another driving style.
      const { height, look } = state.values;
      state = { preset: name, base: name, values: { ...PRESETS[name].values, height, look } };
      apply(); save(); render();
    });
    presets.appendChild(b);
  }
  function render() {
    for (const [k, , min, max, , unit] of FIELDS) {
      const el = panel.querySelector('#feel-' + k), n = state.values[k];
      el.value = String(n);
      el.style.setProperty('--fill', ((n - min) / (max - min) * 100) + '%');
      panel.querySelector('#feel-out-' + k).textContent = +n.toFixed(1) + unit;
    }
    for (const b of presets.children) b.setAttribute('aria-pressed', String(b.dataset.preset === state.preset));
    panel.querySelector('#feel-state').textContent = state.preset === 'Custom' ? 'Custom · from ' + state.base : state.preset;
    panel.querySelector('#feel-note').textContent = PRESETS[state.base].note;
    panel.querySelector('#feel-text').hidden = true;
    panel.querySelector('#feel-copy').textContent = 'Copy settings';
  }
  for (const [k] of FIELDS) {
    panel.querySelector('#feel-' + k).addEventListener('input', (e) => {
      state.values[k] = Number(e.target.value);
      state.preset = 'Custom';
      apply(); save(); render();
    });
  }
  function toggle(open) {
    feel.open = open; panel.hidden = !open;
    gear.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('feel-open', open);
    onToggle(open);
    if (open) { render(); panel.querySelector('#feel-close').focus({ preventScroll: true }); }
    else if (document.activeElement && panel.contains(document.activeElement)) document.activeElement.blur();
  }
  gear.addEventListener('click', () => toggle(!feel.open));
  panel.querySelector('#feel-close').addEventListener('click', () => toggle(false));
  addEventListener('keydown', (e) => {
    if (feel.open && e.code === 'Escape') { e.preventDefault(); toggle(false); }
  });
  panel.querySelector('#feel-copy').addEventListener('click', async () => {
    const text = feelText(), area = panel.querySelector('#feel-text'), btn = panel.querySelector('#feel-copy');
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {}
    if (!ok) {
      area.hidden = false; area.value = text; area.focus(); area.select();
      try { ok = document.execCommand('copy'); } catch {}
    }
    area.hidden = ok;
    btn.textContent = ok ? 'Copied' : 'Copy selected text';
  });
  render();
  Object.assign(window, { feel, feelText, CAMERA });
}
