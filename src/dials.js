// Driving dials (0-100, 50 = the Dec 28 drift build with steering -30%). Saved on this device.
import { TUNE } from './vehicle.js';
const BASE = { ...TUNE };
const KEY = 'ned-dials-v5';
const DEF = { accel: 50, steps: 5, drift: 50, top: 50, brakes: 50, grip: 50, highsteer: 50, centre: 50 };
const RANGE = { steps: [1, 10] };
const DIALS = [
  ['accel', 'Acceleration', 'Easy', 'Punchy'],
  ['steps', 'Steering steps each side of 0', '1 = twitchy', '10 = calm'],
  ['drift', 'Drift', 'Mild', 'Wild'],
  ['top', 'Top speed', 'Slower', 'Faster'],
  ['brakes', 'Brakes', 'Soft', 'Strong'],
  ['grip', 'Tire grip', 'Slippery', 'Glued'],
  ['highsteer', 'Steering at high speed', 'Less', 'More'],
  ['centre', 'Wheel snap back to centre', 'Slow', 'Fast'],
];
const m = (n, lo, mid, hi) => n <= 50 ? lo + (mid - lo) * (n / 50) : mid + (hi - mid) * ((n - 50) / 50);
export function setupDials(chase) {
  const CAM = { dist: chase.dist, height: chase.height };
  let st = { ...DEF };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
  const apply = () => {
    const a = m(st.accel, .6, 1, 1.5);
    TUNE.accel = BASE.accel * a; TUNE.reverseAccel = BASE.reverseAccel * a;
    const k = 5 / st.steps; TUNE.steerRate = BASE.steerRate * k; TUNE.maxSteer = Math.min(0.7, BASE.maxSteer * Math.sqrt(k));
    TUNE.driftGrip = m(st.drift, 3.2, BASE.driftGrip, .9);
    TUNE.driftYawKick = m(st.drift, .45, BASE.driftYawKick, 1.3);
    TUNE.maxDriftSlip = m(st.drift, .4, BASE.maxDriftSlip, .8);
    TUNE.maxSpeed = BASE.maxSpeed * m(st.top, .7, 1, 1.25);
    TUNE.brake = BASE.brake * m(st.brakes, .55, 1, 1.5);
    TUNE.grip = BASE.grip * m(st.grip, .5, 1, 1.8);
    TUNE.slideGrip = BASE.slideGrip * m(st.grip, .5, 1, 1.8);
    TUNE.steerHighFrac = Math.min(1, BASE.steerHighFrac * m(st.highsteer, .55, 1, 1.8));
    TUNE.steerReturn = BASE.steerReturn * m(st.centre, .4, 1, 1.8);
    localStorage.setItem(KEY, JSON.stringify(st));
    read.textContent = DIALS.map(([k, l]) => `${l} ${st[k]}`).join(' · ');
  };
  const btn = document.createElement('button');
  btn.id = 'dialsBtn'; btn.className = 'tag'; btn.type = 'button'; btn.textContent = 'Dials'; btn.setAttribute('aria-label', 'Driving dials');
  const panel = document.createElement('div'); panel.id = 'dialsPanel'; panel.hidden = true;
  panel.innerHTML = '<h3>Driving dials</h3>' + DIALS.map(([k, l, lo, hi]) =>
    `<label><span class="dl">${l} <b id="dv-${k}"></b></span><input type="range" min="${(RANGE[k]||[0,100])[0]}" max="${(RANGE[k]||[0,100])[1]}" step="1" data-k="${k}"><span class="ends"><i>${lo}</i><i>${hi}</i></span></label>`).join('') +
    '<p class="read"></p><div class="row"><button class="reset">Reset</button><button class="close">Drive</button></div>';
  const read = panel.querySelector('.read');
  panel.querySelectorAll('input').forEach(inp => {
    const k = inp.dataset.k; inp.value = st[k]; panel.querySelector('#dv-' + k).textContent = st[k];
    inp.addEventListener('input', () => { st[k] = +inp.value; panel.querySelector('#dv-' + k).textContent = st[k]; apply(); });
  });
  panel.querySelector('.reset').onclick = () => { st = { ...DEF }; panel.querySelectorAll('input').forEach(i => { i.value = st[i.dataset.k]; panel.querySelector('#dv-' + i.dataset.k).textContent = st[i.dataset.k]; }); apply(); };
  panel.querySelector('.close').onclick = () => { panel.hidden = true; };
  btn.onclick = () => { panel.hidden = !panel.hidden; };
  ['pointerdown', 'touchstart', 'keydown'].forEach(ev => { panel.addEventListener(ev, e => e.stopPropagation(), { passive: true }); btn.addEventListener(ev, e => e.stopPropagation(), { passive: true }); });
  (document.querySelector('.topbtns') || document.body).prepend(btn); document.body.append(panel);
  const css = document.createElement('style');
  css.textContent = `
#dialsPanel{position:fixed;top:calc(56px + env(safe-area-inset-top));right:10px;z-index:60;width:min(300px,calc(100vw - 20px));max-height:calc(100vh - 70px);overflow:auto;padding:12px 14px;background:#f3ecdc;color:#1d1a14;border:2px solid #1d1a14;border-radius:4px;box-shadow:4px 4px 0 #1d1a14;font:14px/1.3 system-ui,sans-serif}
#dialsPanel h3{margin:0 0 8px;font-size:15px;text-transform:uppercase;letter-spacing:.06em}
#dialsPanel label{display:block;margin:10px 0}
#dialsPanel .dl{display:flex;justify-content:space-between;font-weight:600}
#dialsPanel input{width:100%;accent-color:#c8461f;height:28px}
#dialsPanel .ends{display:flex;justify-content:space-between;font-size:11px;opacity:.7}
#dialsPanel .read{font-size:12px;margin:8px 0;padding:6px;background:#fff8;border:1px dashed #1d1a14}
#dialsPanel .row{display:flex;gap:8px}
#dialsPanel .row button{flex:1;padding:9px;font-weight:700;border:2px solid #1d1a14;border-radius:4px;background:#fff;color:#1d1a14}
#dialsPanel .row .close{background:#c8461f;color:#fff}`;
  document.head.append(css);
  apply();
  // Camera zoom: pinch on the screen (phone) or mouse wheel (laptop). 0 = close and low, 1 = far and high.
  let z = +(localStorage.getItem('ned-cam-zoom') ?? 0.35);
  const setZoom = v => { z = Math.min(1, Math.max(0, v)); chase.height = 1.8 + 3.2 * z; chase.dist = 5.2 + 4.6 * z; localStorage.setItem('ned-cam-zoom', z.toFixed(3)); };
  setZoom(z);
  const cv = document.getElementById('c');
  addEventListener('wheel', e => { if (panel.contains(e.target)) return; e.preventDefault(); setZoom(z + e.deltaY * 0.0012); }, { passive: false });
  let pd = 0;
  const dist2 = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  cv.addEventListener('touchstart', e => { if (e.targetTouches.length === 2) pd = dist2(e.targetTouches); }, { passive: true });
  cv.addEventListener('touchmove', e => { if (e.targetTouches.length === 2 && pd) { const d = dist2(e.targetTouches); setZoom(z - (d - pd) * 0.004); pd = d; e.preventDefault(); } }, { passive: false });
  cv.addEventListener('touchend', e => { if (e.targetTouches.length < 2) pd = 0; }, { passive: true });
}
