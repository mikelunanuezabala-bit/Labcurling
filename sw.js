// Service worker: guarda la app para que funcione sin conexión (en la pista, sin cobertura).
// Al cambiar archivos, sube VERSION para que los móviles descarguen la versión nueva.
const VERSION = 'lab-v2.0.0';
// El motor de IA (unos 24 MB) no se descarga al instalar: se guarda la primera vez que se usa,
// en una caché aparte que no se borra al actualizar la app.
const AI_CACHE = 'ia-motor-v1';
const FILES = ["./", "./css/app.css", "./css/components.css", "./css/tokens.css", "./img/favicon-32.png", "./img/icon-180.png", "./img/icon-192.png", "./img/icon-512.png", "./index.html", "./js/actions.js", "./js/app.js", "./js/backup.js", "./js/db.js", "./js/draw.js", "./js/export.js", "./js/icons.js", "./js/match.js", "./js/media.js", "./js/player.js", "./js/pose.js", "./js/screens/ai.js", "./js/screens/compare.js", "./js/screens/grid.js", "./js/screens/home.js", "./js/screens/library.js", "./js/screens/match.js", "./js/screens/notes.js", "./js/screens/settings.js", "./js/screens/viewer.js", "./js/screens/vo.js", "./js/statslink.js", "./js/stone.js", "./js/ui.js", "./js/voiceover.js", "./js/zip.js", "./manifest.webmanifest", "./partido_fijo.json", "./vendor/mp4-muxer.mjs"];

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
  if (new URL(req.url).pathname.includes('/vendor/mediapipe/')) {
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
