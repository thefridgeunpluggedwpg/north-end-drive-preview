// North End Drive offline cache. Network-first keeps published updates current; cache serves offline play.
const VERSION = '0.1.0';
const CACHE = 'ned-jolt-preview-v' + VERSION;
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./style.css",
  "./src/block.js",
  "./src/car.js",
  "./src/feel.js",
  "./src/chase.js",
  "./src/main.js",
  "./src/neighbourhood.js",
  "./src/polish.js",
  "./src/rng.js",
  "./src/textures.js",
  "./src/vehicle.js",
  "./src/jolt-vehicle.js",
  "./vendor/jolt/jolt-physics.wasm.js",
  "./vendor/jolt/jolt-physics.wasm.wasm",
  "./vendor/recast/recast-navigation.mjs",
  "./vendor/recast/recast-navigation.wasm.js",
  "./vendor/recast/recast-navigation.wasm.wasm",
  "./vendor/addons/environments/RoomEnvironment.js",
  "./vendor/addons/postprocessing/EffectComposer.js",
  "./vendor/addons/postprocessing/MaskPass.js",
  "./vendor/addons/postprocessing/OutputPass.js",
  "./vendor/addons/postprocessing/Pass.js",
  "./vendor/addons/postprocessing/RenderPass.js",
  "./vendor/addons/postprocessing/ShaderPass.js",
  "./vendor/addons/postprocessing/UnrealBloomPass.js",
  "./vendor/addons/shaders/CopyShader.js",
  "./vendor/addons/shaders/LuminosityHighPassShader.js",
  "./vendor/addons/shaders/OutputShader.js",
  "./vendor/addons/utils/BufferGeometryUtils.js",
  "./vendor/three.core.js",
  "./vendor/three.module.js",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('ned-jolt-preview-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok && res.type === 'basic') {
        const key = url.origin + url.pathname;
        await cache.put(key, res.clone());
      }
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html') || await cache.match('./');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
