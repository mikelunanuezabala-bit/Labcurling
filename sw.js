// Service worker: guarda la app para que funcione sin conexión (en la pista, sin cobertura).
// Al cambiar archivos, sube VERSION para que los móviles descarguen la versión nueva.
const VERSION = 'lab-v2.3.0';
// El motor de IA (unos 24 MB) no se descarga al instalar: se guarda la primera vez que se usa,
// en una caché aparte que no se borra al actualizar la app.
const AI_CACHE = 'ia-motor-v1';
const FILES = ["./", "./acceso.js", "./actions.js", "./ai.js", "./app.css", "./app.js", "./backup.js", "./compare.js", "./components.css", "./db.js", "./directo.js", "./draw.js", "./export.js", "./favicon-v2-32.png", "./grid.js", "./home.js", "./icon-v2-180.png", "./icon-v2-192.png", "./icon-v2-512.png", "./icons.js", "./index.html", "./library.js", "./manifest.webmanifest", "./match.js", "./media.js", "./mp4-muxer.mjs", "./notes.js", "./pantalla-partido.js", "./pantalla-piedra.js", "./piedra.js", "./player.js", "./pose.js", "./settings.js", "./statslink.js", "./stone.js", "./tokens.css", "./ui.js", "./viewer.js", "./vo.js", "./voiceover.js", "./zip.js"];

self.addEventListener('install', e => {
  // La versión nueva se activa en cuanto se descarga (la app avisa para recargar).
  // cache: 'reload' evita copiar archivos viejos de la caché del navegador (GitHub Pages guarda 10 minutos)
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== AI_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (/\/(vision_bundle\.mjs|vision_wasm_internal\.(js|wasm)|pose_landmarker_full\.task)$/.test(new URL(req.url).pathname)) {
    e.respondWith(caches.open(AI_CACHE).then(c => c.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }))));
    return;
  }
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
