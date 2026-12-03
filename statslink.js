// Enlace con Stats Curling. Las dos apps están publicadas en la misma cuenta de GitHub, así que el navegador
// las trata como la misma web y pueden leerse los datos guardados en el móvil, sin servidor.
// · Lab Curling LEE el partido abierto en Stats Curling (clave «statsCurling2») para elegir el tiro.
// · Lab Curling ESCRIBE los datos físicos de cada tiro vinculado en su propia clave («labCurling.tiros»),
//   que Stats Curling lee para mostrarlos y exportarlos. Así ninguna app pisa los datos de la otra.
export const STATS_KEY = 'statsCurling2';
export const LINK_KEY = 'labCurling.tiros';

export function readStats() {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return null;
    const S = JSON.parse(raw);
    if (!S || !Array.isArray(S.shots)) return null;
    return S;
  } catch (e) { return null; }
}
const teamName = (S, t) => (S.teams && S.teams[t]) || `Equipo ${t + 1}`;
const colorName = (S, t) => ({ rojo: 'Rojo', amarillo: 'Amarillo', verde: 'Verde', azul: 'Azul', naranja: 'Naranja', morado: 'Morado', rosa: 'Rosa', negro: 'Negro' }[(S.colors || [])[t]] || (t ? 'Amarillo' : 'Rojo'));
// Clave de un tiro de Stats Curling: partido + end + equipo + piedra
export const statsKey = (S, x) => [S.info?.partido || '', x.end, x.t, x.stone].join('|');
export function statsShotLabel(S, x) {
  return [`End ${x.end}`, `piedra ${x.stone}`, `${teamName(S, x.t)} (${colorName(S, x.t)})`, x.name ? `${x.player} (${x.name})` : x.player, x.type, x.score !== '' && x.score != null ? `nota ${x.score}` : ''].filter(Boolean).join(' · ');
}
// Etiquetas de Lab Curling a partir de un tiro de Stats Curling
export function labelsFromStats(S, x) {
  return {
    end: x.end, piedra: x.stone, equipo: teamName(S, x.t), color: colorName(S, x.t), jugador: x.name ? `${x.player} (${x.name})` : x.player,
    tipo: x.type || '', rot: x.rot || '', nota: x.score ?? '', notas: '', statsKey: statsKey(S, x), statsPartido: S.info?.partido || ''
  };
}
function readLinks() { try { return JSON.parse(localStorage.getItem(LINK_KEY) || '{}') || {}; } catch (e) { return {}; } }
// Datos físicos del tiro que verá Stats Curling
export function writeLink(key, S) {
  if (!key) return;
  const all = readLinks();
  const f = (v, d = 2) => (v == null || !isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
  all[key] = {
    hogHog: f(S.hog?.dt), fuerzaMedia: f(S.hog?.v), backHog: f(S.backHog?.dt), fuerzaHog: f(S.hogLocal?.v), barridoIzq: f(S.izq?.mean, 1), barridoDer: f(S.der?.mean, 1),
    tiempoBarridoIzq: f(S.izq?.secs, 1), tiempoBarridoDer: f(S.der?.secs, 1), escobaIzqCm: S.brooms?.izq ?? null, escobaDerCm: S.brooms?.der ?? null,
    distBotonCm: S.final ? Math.round(S.final.dist * 100) : null, actualizado: new Date().toISOString()
  };
  try { localStorage.setItem(LINK_KEY, JSON.stringify(all)); } catch (e) {}
}
export function removeLink(key) { const all = readLinks(); delete all[key]; try { localStorage.setItem(LINK_KEY, JSON.stringify(all)); } catch (e) {} }
