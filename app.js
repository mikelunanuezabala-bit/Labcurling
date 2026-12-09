// Arranque y navegación por rutas (#/...). Cada pantalla devuelve una función de limpieza.
import { renderHome } from './home.js';
import { renderAthlete, renderTrash } from './library.js';
import { renderViewer } from './viewer.js';
import { renderCompare } from './compare.js';
import { renderVoiceover } from './vo.js';
import { renderSettings } from './settings.js';
import { renderMatch } from './pantalla-partido.js';
import { toast } from './ui.js';
import { startGate, onSession } from './acceso.js';

const routes = [
  [/^#?\/?$/, () => renderHome('athletes')],
  [/^#\/modelos$/, () => renderHome('models')],
  [/^#\/partidos$/, () => renderHome('matches')],
  [/^#\/piedra$/, () => renderHome('stone')],
  [/^#\/p\/([\w-]+)$/, m => renderMatch(m[1])],
  [/^#\/d\/([\w-]+)$/, m => renderAthlete(m[1])],
  [/^#\/v\/([\w-]+)$/, m => renderViewer(m[1])],
  [/^#\/c\/([\w-]+)(?:\/([\w-]+))?$/, m => renderCompare(m[1], m[2])],
  [/^#\/vo\/([\w-]+)$/, m => renderVoiceover(m[1])],
  [/^#\/papelera$/, () => renderTrash()],
  [/^#\/ajustes$/, () => renderSettings()]
];

let cleanup = null, seq = 0;

async function route() {
  const my = ++seq;
  try { cleanup?.(); } catch (e) { console.warn(e); }
  cleanup = null;
  const hash = location.hash || '#/';
  const r = routes.find(([re]) => re.test(hash));
  // Cada pantalla recibe un contenedor nuevo. Si la anterior aún estaba cargando, termina en el viejo,
  // que ya no está en la página: no puede pintar encima de la nueva ni dar errores.
  const old = document.getElementById('app');
  const root = old.cloneNode(false);
  root.removeAttribute('data-theme');
  old.replaceWith(root);
  document.documentElement.dataset.theme = '';
  if (!r) { location.replace('#/'); return; }
  try {
    const c = await r[1](hash.match(r[0]));
    if (my !== seq) { c?.(); return; }
    cleanup = c;
    const h1 = root.querySelector('h1');
    const t = h1 ? (h1.getAttribute('aria-label') || h1.textContent).trim() : '';
    document.title = t && t !== 'Lab Curling' ? `${t} · Lab Curling` : 'Lab Curling · Análisis de curling';
  } catch (e) {
    console.error(e);
    root.innerHTML = `<div class="empty"><h1 class="t-lg">Algo ha fallado</h1><p>${String(e.message || e)}</p><a class="btn btn--primary" href="#/">Volver al inicio</a></div>`;
  }
}

window.addEventListener('hashchange', route);
route();
// Acceso con cuenta (igual que Stats Curling)
// Ajustes muestra la cuenta: si la sesión cambia mientras está abierta, se vuelve a pintar
onSession(() => { if (location.hash === '#/ajustes') route(); });
startGate();

// Funcionamiento sin conexión y actualizaciones
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then(reg => reg.update?.()).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;                 // primera instalación: no hace falta avisar
    toast('Hay una versión nueva de la app. Tus datos se conservan.', { action: 'Actualizar', onAction: () => location.reload(), ms: 15000 });
  });
}
// Pedir que el navegador no borre los datos
navigator.storage?.persist?.().catch(() => {});
