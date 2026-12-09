// Análisis de partido: lista de partidos y pantalla de un partido (vídeo, tiros, ficha de cada tiro).
import { videos, matches, shots as shotsDb } from './db.js';
import { readVideo, pickFiles } from './media.js';
import { Player, mountControls } from './player.js';
import { analyzeShot, summarize, sheetTrack, findCuts, drawShot, drawSheet, makeCalibration, CALIB_POINTS, SHOT_TYPES, ROTATIONS, ENDS, TAPES, positionOf, RINGS, TEE_TO_HOG } from './match.js';
import { analyzeSweepers, sweeperSummary } from './pose.js';
import { readStats, statsShotLabel, labelsFromStats, writeLink, removeLink } from './statslink.js';
import { athletes } from './db.js';
import { STONE_KH } from './stone.js';
import { exportMp4, exportSupported } from './export.js';
import { esc, toast, actions, confirmSheet, fieldSheet, sheet, shareFile, fmtShort, emptyState } from './ui.js';
import { icon } from './icons.js';
import { newPiedra, renderPiedra } from './pantalla-piedra.js';

const CALLES = ['A', 'B', 'C', 'D', 'E', 'F'].map(c => ({ value: c, label: 'Calle ' + c }));
const fmt = (n, d = 2) => (n == null || !isFinite(n) ? '—' : n.toFixed(d).replace('.', ','));
const fmtT = ms => fmt(ms / 1000, 2) + ' s';
const CREDIT_CSV = '© 2026 Mikel Unanue. Todos los derechos reservados. Prohibido compartir esta aplicación, su enlace o sus documentos sin el consentimiento del autor.';

// ---------- Lista (pestaña Partidos de Inicio) ----------
const TXT = {
  partido: { one: 'partido', New: 'Nuevo partido', empty: ['Análisis de partido', 'Importa el vídeo de un partido (mejor con el móvil fijo en un soporte). La app sigue cada piedra y mide la fuerza (hog a hog, back line–hog), el barrido y las escobas, y lo enlaza con Stats Curling.'], shot: 'Tiro', back: '#/partidos' },
  piedra: { one: 'sesión', New: 'Nueva sesión', empty: ['Piedra y barrido', 'Graba los lanzamientos con el móvil en el hack contrario, sobre la línea central, en 4K y sin tocar el zoom. Pega una tira amarilla ancha en la banda de golpeo de la piedra. La app mide la distancia a la línea central, hog a hog, la fuerza, dónde se para, las vueltas y, si hay barredores, el barrido.'], shot: 'Lanzamiento', back: '#/piedra' }
};
const sectionOf = m => m.section || 'partido';

export async function matchesBody(section = 'partido') {
  const T = TXT[section];
  const list = (await matches.list()).filter(m => sectionOf(m) === section);
  if (!list.length) return emptyState(section === 'piedra' ? 'circle' : 'film', T.empty[0], T.empty[1], `<button class="btn btn--primary" data-newmatch>${icon('upload')}${T.New}</button>`);
  const counts = await Promise.all(list.map(m => shotsDb.byMatch(m.id).then(s => s.length)));
  return `<ul class="list" role="list">${list.map((m, i) => `<li><a class="row" href="#/p/${m.id}">
      <span class="avatar" aria-hidden="true">${icon('film')}</span>
      <span class="row__body"><span class="row__name">${esc(m.title || 'Partido')}</span><br>
      <span class="t-sm t-muted">${[m.date ? fmtShort(m.date) : '', m.place, m.calle ? 'calle ' + m.calle : '', counts[i] === 1 ? '1 ' + T.shot.toLowerCase() : counts[i] + ' ' + T.shot.toLowerCase() + 's', section === 'partido' && m.fixed ? 'cámara fija' : '', section === 'piedra' ? (m.setup === 'hack' ? (m.calib6 ? 'pista calibrada' : 'sin calibrar') : 'formato anterior') : '', section === 'piedra' && m.video_ids?.length > 1 ? m.video_ids.length + ' vídeos' : '', section !== 'piedra' && m.tape ? 'tira ' + (TAPES[m.tape]?.label || '').toLowerCase() : ''].filter(Boolean).map(esc).join(' · ')}</span></span>
      ${icon('chevron-right', 't-muted')}</a></li>`).join('')}</ul>
    <div class="pad"><button class="btn btn--primary btn--block" data-newmatch>${icon('upload')}${T.New}</button></div>`;
}

const TAPE_OPTS = [{ value: '', label: 'Sin tira (no se cuentan vueltas)' }, ...Object.entries(TAPES).map(([k, t]) => ({ value: k, label: t.label }))];
const matchForm = (m = {}, section = sectionOf(m)) => fieldSheet(m.id ? (section === 'piedra' ? 'Datos de la sesión' : 'Datos del partido') : TXT[section].New, [
  { name: 'title', label: section === 'piedra' ? 'Sesión' : 'Partido', value: m.title || '', hint: section === 'piedra' ? 'Por ejemplo: Colocaciones de dentro, grupo nacional' : 'Por ejemplo: España – Noruega, sesión 4' },
  { name: 'place', label: 'Lugar (opcional)', value: m.place || '', hint: 'Por ejemplo: Jaca' },
  { name: 'calle', label: 'Calle', type: 'select', value: m.calle || 'A', options: CALLES },
  { name: 'date', label: 'Fecha', type: 'date', value: (m.date || new Date().toISOString()).slice(0, 10) },
  ...(section === 'piedra'
    ? [{ name: 'tape', label: 'Tira de color en el granito', type: 'select', value: m.tape || '', options: TAPE_OPTS, hint: 'Para contar las vueltas con cámara frontal. Mejor un color fluorescente que no haya en la pista.' }]
    : [{ name: 'fixed', label: 'Grabado con cámara fija (móvil quieto en un soporte)', type: 'checkbox', value: m.fixed ?? true }])
], { ok: m.id ? 'Guardar' : 'Elegir vídeo', validate: d => !d.title.trim() ? { title: section === 'piedra' ? 'Escribe un nombre para la sesión.' : 'Escribe un nombre para el partido.' } : null });

export async function newMatch(section = 'partido') {
  if (section === 'piedra') return newPiedra();
  const r = await matchForm({}, section);
  if (!r) return null;
  const [f] = await pickFiles({ multiple: false });
  if (!f) return null;
  toast('Preparando el vídeo…', { ms: 2500 });
  try {
    const info = await readVideo(f);
    const v = await videos.create({ kind: 'partido', title: r.title.trim(), fps: info.fps, duration_ms: info.duration_ms, width: info.width, height: info.height, thumb: info.thumb, size: f.size, source: 'imported' }, f);
    const m = await matches.save({ section, title: r.title.trim(), place: r.place.trim(), calle: r.calle, date: r.date, fixed: section === 'piedra' ? true : r.fixed, tape: r.tape || null, video_id: v.id });
    return m;
  } catch (e) {
    console.error(e);
    toast(e.name === 'QuotaExceededError' ? 'No hay espacio suficiente para este vídeo. Prueba con un trozo más corto del partido.' : 'Este vídeo no se puede abrir. Prueba con un .MP4 o .MOV.', { type: 'error', ms: 7000 });
    return null;
  }
}

// ---------- Pantalla de un partido ----------
export async function renderMatch(id) {
  const root = document.getElementById('app');
  let m = await matches.get(id);
  if (!m) { root.innerHTML = emptyState('film', 'Este partido no existe', 'Puede que se haya borrado.', '<a class="btn btn--primary" href="#/partidos">Volver a Partidos</a>'); return; }
  if (sectionOf(m) === 'piedra' && m.setup === 'hack') return renderPiedra(id);   // Piedra y barrido (cámara en el hack contrario)
  const v = await videos.get(m.video_id), blob = v && await videos.blob(v.id);
  const section = sectionOf(m), T = TXT[section], isStone = section === 'piedra';
  root.dataset.theme = 'dark'; document.documentElement.dataset.theme = 'dark';
  const head = t => `<header class="header header--dark"><a class="ibtn" href="${T.back}" aria-label="Volver">${icon('chevron-left')}</a>
      <h1 class="t-sm header__title truncate" style="font-weight:700">${esc(t)}</h1>
      <button class="ibtn" data-more aria-label="Opciones del partido">${icon('ellipsis-vertical')}</button></header>`;
  if (!blob) { root.innerHTML = head(m.title) + emptyState('cloud-off', 'No encuentro el vídeo de este partido', 'Puede que venga de una copia sin vídeos.'); return; }

  root.innerHTML = head(m.title) + `
    <div class="viewer">
      <div class="viewer__stage"><div data-stage></div><span class="frame-info num" data-finfo aria-hidden="true"></span></div>
      <div class="viewer__side">
        <div class="aihint" data-hint role="status" hidden></div>
        <div data-controls></div>
        <section class="ai card" data-panel aria-label="${isStone ? 'Análisis de la piedra' : 'Análisis del partido'}"></section>
        <section class="ai card" data-detail aria-label="Ficha" hidden></section>
        <section class="mt-shots" data-shots aria-label="${T.shot}s"></section>
      </div>
    </div>`;
  const q = s => root.querySelector(s);
  const player = new Player(q('[data-stage]'), { blob, meta: v });
  try { await player.ready; } catch (e) { q('[data-stage]').innerHTML = emptyState('triangle-alert', 'No puedo reproducir este vídeo', 'Este formato no se puede abrir en este navegador.'); }
  const controls = mountControls(q('[data-controls]'), player);
  const offT = player.on('time', () => { q('[data-finfo]').textContent = `${player.currentTime.toFixed(2).replace('.', ',')} s`; live(); });

  let list = await shotsDb.byMatch(id);
  let sel = null, running = null, stopRef = null, interaction = null, draft = null, calibPts = [];
  let showTrail = true, showSheet = true;
  const cal = () => (m.calib ? makeCalibration(m.calib.pts, m.calib.aspect) : null);
  let CAL = cal();
  const sumCache = new Map();
  const sumOf = s => { const k = s.id + (s.updated_at || '') + (m.calib ? JSON.stringify(m.calib.pts) : ''); if (!sumCache.has(k)) sumCache.set(k, summarize(s, CAL)); return sumCache.get(k); };
  const setMarkers = () => player.setMarkers((m.cuts || []).map(c => ({ t_ms: c * 1000, phase: 'plano' })));
  setMarkers();

  // capa sobre el vídeo
  const overlay = (c, o, t) => {
    if (CAL && showSheet && m.fixed) drawSheet(c, o, CAL);
    for (const s of list) drawShot(c, o, s, t, { trail: showTrail && !!m.fixed, active: s.id === sel });
    if (draft) {
      const r = o.rect, p = [r.x + draft.x * r.w, r.y + draft.y * r.h], rx = Math.max(4, draft.r * r.w);
      c.save(); c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.setLineDash([6, 4]); c.beginPath(); c.ellipse(p[0], p[1], rx, rx * STONE_KH, 0, 0, Math.PI * 2); c.stroke(); c.restore();
    }
    if (interaction === 'calib') {
      const r = o.rect; c.save();
      calibPts.forEach(([x, y], k) => { const p = [r.x + x * r.w, r.y + y * r.h]; c.beginPath(); c.arc(p[0], p[1], 7, 0, Math.PI * 2); c.fillStyle = '#FFD618'; c.fill(); c.strokeStyle = '#0f141a'; c.lineWidth = 2; c.stroke(); c.fillStyle = '#0f141a'; c.font = '700 10px system-ui'; c.fillText(String(k + 1), p[0] - 3, p[1] + 4); });
      c.restore();
    }
  };
  player.overlays.push(overlay);

  const hint = (text, onCancel) => {
    const h = q('[data-hint]'); h.hidden = !text;
    h.innerHTML = text ? `<span>${esc(text)}</span>${onCancel ? '<button class="btn btn--sm btn--secondary" data-hc>Cancelar</button>' : ''}` : '';
    if (text && onCancel) h.querySelector('[data-hc]').onclick = onCancel;
  };

  // ---------- Panel principal ----------
  function paintPanel() {
    const P = q('[data-panel]');
    if (running) return;
    const calibOk = !!CAL;
    P.innerHTML = `
      <div class="ai__head"><h2 class="t-sm ai__title">${icon('sparkles')}${isStone ? 'Viaje de la piedra' : 'Análisis del partido'} <span class="ai__badge">${m.fixed ? 'Cámara fija' : 'Cámara en movimiento'}</span></h2></div>
      <p class="t-xs t-muted ai__lead">${isStone ? 'Calibra la calle una vez. Para cada lanzamiento, ve al momento en que la piedra empieza a moverse y pulsa «Nuevo lanzamiento».' : 'Para cada tiro, ve al momento en que se suelta la piedra y pulsa «Nuevo tiro».'} La app la sigue hasta que se para, se pierde o cambia el plano.${m.tape ? ` Cuenta las vueltas con la tira ${TAPES[m.tape].label.toLowerCase()}.` : ''}</p>
      <div class="ai__row">
        <button class="btn btn--primary" data-new>${icon('circle')}Nuevo ${T.shot.toLowerCase()}</button>
        ${m.fixed ? `<button class="btn btn--secondary btn--sm" data-calib>${icon('ruler')}${calibOk ? 'Calibrar de nuevo' : 'Calibrar calle'}</button>` : `<button class="btn btn--secondary btn--sm" data-cuts>${icon('film')}Buscar cambios de plano</button>`}
      </div>
      ${m.fixed ? `<p class="t-xs ai__status ${calibOk ? '' : 'is-warn'}">${calibOk ? 'Calle calibrada: trayectoria en metros y velocidad activadas.' : icon('triangle-alert') + 'Sin calibrar: calibra la calle para tener trayectoria en metros y velocidad.'}</p>` : `<p class="t-xs t-muted ai__status">${m.cuts ? `${m.cuts.length} cambios de plano marcados en la barra del vídeo.` : 'Con cámara en movimiento se miden el hog a hog y el barrido; la trayectoria en metros necesita cámara fija.'}</p>`}
      <div class="ai__row">
        ${m.fixed ? `<button class="btn btn--sm ${showTrail ? 'is-active' : ''}" data-trail aria-pressed="${showTrail}">${icon('chart-line')}Trayectoria</button>` : ''}
        ${m.fixed && calibOk ? `<button class="btn btn--sm ${showSheet ? 'is-active' : ''}" data-sheet aria-pressed="${showSheet}">${icon('circle')}Líneas de la calle</button>` : ''}
      </div>`;
    const on = (s, f) => { const el = P.querySelector(s); if (el) el.onclick = f; };
    on('[data-new]', () => startSeed());
    on('[data-calib]', startCalib);
    on('[data-cuts]', runCuts);
    on('[data-trail]', () => { showTrail = !showTrail; paintPanel(); player.redraw(); });
    on('[data-sheet]', () => { showSheet = !showSheet; paintPanel(); player.redraw(); });
  }

  // ---------- Lista de tiros ----------
  function paintShots() {
    const L = q('[data-shots]');
    if (!list.length) { L.innerHTML = ''; return; }
    L.innerHTML = `<div class="mt-shots__head"><h2 class="t-sm vo-list__h">${T.shot}s (${list.length})</h2>
      <button class="btn btn--sm btn--secondary" data-csv>${icon('download')}Exportar tabla</button></div>
      <ul class="list" role="list">${list.map((s, i) => {
        const S = sumOf(s), lb = s.labels || {};
        const chips = [S.hog ? `hog a hog ${fmt(S.hog.dt)} s` : '', S.backHog ? `back line–hog ${fmt(S.backHog.dt)} s` : '', S.hogLocal?.v ? `fuerza en el hog ${fmt(S.hogLocal.v)} m/s` : '', !isStone && S.izq ? `barrido izq. ${fmt(S.izq.mean, 1)}/s` : '', !isStone && S.der ? `der. ${fmt(S.der.mean, 1)}/s` : '', S.rot && S.rot.total ? `≈${fmt(S.rot.est, 1)} vueltas` : '', S.final && S.direction === 'se acerca' ? `${Math.round(S.final.dist * 100)} cm del botón` : ''].filter(Boolean);
        const tag = isStone ? [lb.deportista, lb.tipo, lb.rot].filter(Boolean).join(' · ')
          : [lb.statsKey ? '🔗 Stats Curling' : '', lb.end ? 'End ' + lb.end : '', lb.piedra ? 'piedra ' + lb.piedra + ' (' + positionOf(+lb.piedra) + ')' : '', lb.equipo, lb.jugador, lb.tipo, lb.nota !== undefined && lb.nota !== '' ? 'nota ' + lb.nota : ''].filter(Boolean).join(' · ');
        return `<li><button class="row mt-shot ${s.id === sel ? 'is-sel' : ''}" data-shot="${s.id}" aria-pressed="${s.id === sel}">
          <span class="avatar num" aria-hidden="true">${i + 1}</span>
          <span class="row__body"><span class="row__name">${T.shot} ${i + 1} · ${fmtT(s.t0 * 1000)}</span>${tag ? `<br><span class="t-xs t-muted">${esc(tag)}</span>` : ''}<br>
          <span class="t-xs">${chips.length ? chips.map(esc).join(' · ') : '<span class="t-muted">Sin datos de fuerza ni de barrido</span>'}</span></span></button></li>`;
      }).join('')}</ul>`;
    L.querySelectorAll('[data-shot]').forEach(b => b.onclick = () => select(b.dataset.shot === sel ? null : b.dataset.shot, true));
    L.querySelector('[data-csv]').onclick = exportCsv;
  }
  function select(sid, seek) {
    sel = sid;
    const s = list.find(x => x.id === sid);
    if (s && seek) { player.pause(); player.seek(s.t0 + 0.001); }
    paintShots(); paintDetail(); player.redraw();
  }

  // ---------- Ficha del tiro ----------
  function paintDetail() {
    const D = q('[data-detail]');
    const s = list.find(x => x.id === sel);
    D.hidden = !s;
    if (!s) { D.innerHTML = ''; return; }
    const S = sumOf(s), n = list.indexOf(s) + 1, lb = s.labels || {}, SW = sweeperSummary(s.sweepers);
    const deg = v => (v == null ? '—' : Math.round(v) + '°');
    const rows = [
      ['Hog a hog', S.hog ? `${fmt(S.hog.dt)} s · fuerza media ${fmt(S.hog.v)} m/s` : (S.crossings.length ? 'Solo se ve una línea de hog' : 'No se ven las líneas de hog')],
      ['Back line a hog', S.backHog ? `${fmt(S.backHog.dt)} s` : (CAL ? (S.direction === 'se acerca' ? 'Cámara en la casa de destino: no se ve' : 'No se ve la back line') : 'Necesita cámara fija calibrada en la casa del lanzador')],
      ['Cruces de hog', S.crossings.length ? S.crossings.map(c => fmtT(c.t) + (c.mode !== 'visto' ? ` (${c.mode})` : '')).join(' · ') : '—'],
      ...(CAL ? [
        ['Fuerza en el hog', S.hogLocal?.v ? `${fmt(S.hogLocal.v)} m/s` : '—'],
        ['Fuerza máxima medida', S.vmax ? `${fmt(S.vmax)} m/s` : '—'],
        ['Dónde se para', S.final ? (S.direction === 'se acerca' ? `a ${Math.round(S.final.dist * 100)} cm del botón · ${S.inHouse ? 'dentro de la casa' : 'fuera de la casa'}` : 'Fuera de la imagen (sigue hacia la otra casa)') : '—']
      ] : []),
      ...(s.tape ? [['Vueltas de la piedra', S.rot && S.rot.total ? `${S.rot.total} completas vistas · ${fmt(S.rot.rps, 2)} vueltas/s · ≈${fmt(S.rot.est, 1)} en el tramo seguido${S.rot.betweenHogs != null ? ` · ≈${fmt(S.rot.betweenHogs, 1)} entre las líneas de hog` : ''}` : 'No se ve la tira (o no da ninguna vuelta completa)']] : []),
      ...(!isStone ? [
        ['Barrido izquierdo', S.izq ? `${fmt(S.izq.mean, 1)} ciclos/s durante ${fmt(S.izq.secs, 1)} s (máx. ${fmt(S.izq.max, 1)})` : 'No se detecta'],
        ['Barrido derecho', S.der ? `${fmt(S.der.mean, 1)} ciclos/s durante ${fmt(S.der.secs, 1)} s (máx. ${fmt(S.der.max, 1)})` : 'No se detecta'],
        ['Escoba–piedra', S.brooms.izq || S.brooms.der ? `izq. ${S.brooms.izq != null ? S.brooms.izq + ' cm' : '—'} · der. ${S.brooms.der != null ? S.brooms.der + ' cm' : '—'} (aprox.)` : '—'],
        ...(SW ? [['Barredores (IA)', `tronco izq. ${deg(SW.izq.trunk)} · der. ${deg(SW.der.trunk)} · palo izq. ${deg(SW.izq.stick)} · der. ${deg(SW.der.stick)}`]] : [])
      ] : []),
      ['Seguimiento', `${fmt(S.duration, 1)} s · piedra encontrada en el ${S.tracked} % · fin: ${S.end}`]
    ];
    const tags = (isStone
      ? [['Deportista', lb.deportista], ['Tipo', lb.tipo], ['Rotación', lb.rot], ['Notas', lb.notas]]
      : [['Stats Curling', lb.statsKey ? 'Vinculado: ' + (lb.statsPartido || 'partido') : ''], ['End', lb.end], ['Piedra', lb.piedra ? `${lb.piedra} (${positionOf(+lb.piedra)})` : ''], ['Equipo', lb.equipo ? lb.equipo + (lb.color ? ` (${lb.color})` : '') : ''], ['Jugador', lb.jugador], ['Tipo', lb.tipo], ['Rotación', lb.rot], ['Puntuación', lb.nota], ['Notas', lb.notas]]
    ).filter(([, x]) => x !== undefined && x !== '' && x !== null);
    if (lb.statsKey) writeLink(lb.statsKey, S);        // Stats Curling ve siempre los datos al día
    D.innerHTML = `
      <div class="ai__head"><h2 class="t-sm ai__title">${icon('flag')}${T.shot} ${n}</h2><button class="ibtn" data-shotmore aria-label="Opciones">${icon('ellipsis-vertical')}</button></div>
      <dl class="mt-dl">${rows.map(([a, b]) => `<div><dt class="t-xs t-muted">${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
      ${!isStone ? `<h3 class="t-xs ai__subh">Frecuencia de barrido</h3><div class="mt-chart" data-swchart role="img"></div>` : ''}
      ${CAL ? `<h3 class="t-xs ai__subh">Fuerza (velocidad)</h3><div class="mt-chart" data-spchart role="img"></div><h3 class="t-xs ai__subh">Trayectoria vista desde arriba</h3><div class="mt-top" data-top role="img" aria-label="Trayectoria de la piedra sobre la casa"></div>` : ''}
      ${s.tape && S.rot ? `<h3 class="t-xs ai__subh">Tira de color (cada pico = una vuelta)</h3><div class="mt-chart" data-rotchart role="img"></div>` : ''}
      ${tags.length ? `<h3 class="t-xs ai__subh">Datos</h3><dl class="mt-dl mt-dl--tags">${tags.map(([a, b]) => `<div><dt class="t-xs t-muted">${esc(a)}</dt><dd>${esc(String(b))}</dd></div>`).join('')}</dl>` : ''}
      <div class="ai__row">
        ${!isStone ? `<button class="btn btn--sm btn--primary" data-link>${icon('link')}${lb.statsKey ? 'Cambiar vínculo' : 'Vincular con Stats Curling'}</button>` : ''}
        <button class="btn btn--sm btn--secondary" data-labels>${icon('tag')}Datos</button>
        <button class="btn btn--sm" data-fix>${icon('move')}Corregir piedra</button>
        ${!isStone ? `<button class="btn btn--sm" data-sweepers>${icon('person-standing')}Barredores (IA)</button>` : ''}
        <button class="btn btn--sm" data-export>${icon('download')}Vídeo</button>
      </div>`;
    const on = (k, f) => { const el = D.querySelector(k); if (el) el.onclick = f; };
    on('[data-labels]', () => editLabels(s));
    on('[data-link]', () => linkStats(s));
    on('[data-fix]', () => startSeed(s));
    on('[data-sweepers]', () => runSweepers(s));
    on('[data-export]', () => exportShot(s));
    on('[data-shotmore]', async () => {
      const r = await actions(`${T.shot} ${n}`, [{ id: 'go', label: 'Ir al principio', icon: 'step-back' }, ...(lb.statsKey ? [{ id: 'unlink', label: 'Quitar el vínculo con Stats Curling', icon: 'unlink' }] : []), { id: 'del', label: `Borrar este ${T.shot.toLowerCase()}`, icon: 'trash-2', danger: true }]);
      if (r === 'go') { player.pause(); player.seek(s.t0 + 0.001); }
      if (r === 'unlink') { removeLink(lb.statsKey); const sv = await shotsDb.save({ ...s, labels: { ...lb, statsKey: '', statsPartido: '' } }); list = list.map(x => (x.id === s.id ? sv : x)); paintShots(); paintDetail(); toast('Vínculo quitado'); }
      if (r === 'del' && await confirmSheet(`¿Borrar este ${T.shot.toLowerCase()}?`, 'Se borran su seguimiento y sus datos. El vídeo no se toca.', { ok: 'Borrar', danger: true })) {
        if (lb.statsKey) removeLink(lb.statsKey);
        await shotsDb.remove(s.id); list = list.filter(x => x.id !== s.id); sel = null; paintShots(); paintDetail(); player.redraw(); toast(`${T.shot} borrado`);
      }
    });
    if (s.tape && S.rot) {
      const t0 = s.times[0], t1 = s.times[s.times.length - 1], mx = Math.max(0.05, ...s.tape.filter(x => x != null));
      axisChart(D.querySelector('[data-rotchart]'), t0, t1, [{ name: 'Tira de color', color: '#4CC38A', pts: s.times.map((t, i) => [t, s.tape[i] == null ? null : s.tape[i] / mx * 100]) }], 100, ' %', `Presencia de la tira de color: ${S.rot.total} vueltas`);
    }
    if (!isStone) chartSweep(D.querySelector('[data-swchart]'), s, S);
    if (CAL) { chartSpeed(D.querySelector('[data-spchart]'), s); topView(D.querySelector('[data-top]'), s, S); }
    live();
  }
  function axisChart(el, t0, t1, series, yMax, unit, label) {
    const X = t => ((t - t0) / (t1 - t0 || 1)) * 100, Y = v => 100 - v / yMax * 100;
    const marks = series.map(sr => sr.dots
      ? sr.pts.map(([t, y]) => `<circle cx="${X(t).toFixed(2)}" cy="${Y(y).toFixed(2)}" r="1.6" fill="${sr.color}" vector-effect="non-scaling-stroke"/>`).join('')
      : `<path d="${sr.pts.map(([t, y], k) => (y == null ? '' : `${k && sr.pts[k - 1][1] != null ? 'L' : 'M'}${X(t).toFixed(2)} ${Y(y).toFixed(2)}`)).join(' ')}" fill="none" stroke="${sr.color}" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join('');
    el.innerHTML = `<div class="ai__axis t-xs num"><span>${yMax}${unit}</span><span>0</span></div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="ai__svg" aria-hidden="true">${marks}<line data-ph x1="0" x2="0" y1="0" y2="100" class="ai__ph" vector-effect="non-scaling-stroke"/></svg>
      <div class="mt-legend t-xs">${series.map(sr => `<span><i style="background:${sr.color}"></i>${esc(sr.name)}</span>`).join('')}</div>`;
    el.setAttribute('aria-label', label + '. Toca para ir a ese momento.');
    el.dataset.t0 = t0; el.dataset.t1 = t1;
    const svg = el.querySelector('svg');
    svg.onpointerdown = e => { const b = svg.getBoundingClientRect(); player.pause(); player.seek((t0 + (e.clientX - b.left) / b.width * (t1 - t0)) / 1000); };
  }
  function chartSweep(el, s, S) {
    const t0 = s.times[0], t1 = s.times[s.times.length - 1];
    axisChart(el, t0, t1, [
      { name: 'Barredor izquierdo', color: '#5b9dff', dots: true, pts: S.sweep.izq.map(x => [x.t, x.f]) },
      { name: 'Barredor derecho', color: '#FFD618', dots: true, pts: S.sweep.der.map(x => [x.t, x.f]) }
    ], 8, '/s', `Frecuencia de barrido del tiro: ${S.izq ? 'izquierdo ' + fmt(S.izq.mean, 1) : 'izquierdo sin datos'}, ${S.der ? 'derecho ' + fmt(S.der.mean, 1) : 'derecho sin datos'} ciclos por segundo`);
  }
  function chartSpeed(el, s) {
    const st = sheetTrack(s, CAL), t0 = s.times[0], t1 = s.times[s.times.length - 1];
    const vmax = Math.max(1, ...st.speed.filter(x => x != null)), top = Math.ceil(vmax * 2) / 2;
    axisChart(el, t0, t1, [{ name: 'Fuerza (velocidad, m/s)', color: '#ff9f43', pts: s.times.map((t, i) => [t, st.speed[i]]) }], top, ' m/s', 'Fuerza (velocidad) de la piedra en el tiempo');
  }
  function topView(el, s, S) {
    const st = sheetTrack(s, CAL);
    // calle de -2,5 a 2,5 m de ancho; de -2 m (detrás de la casa) a 8 m (pasada la hog)
    const X = x => (x + 2.5) * 20, Y = y => (8 - y) * 20;
    const path = st.P.map((p, k) => (p ? `${k && st.P[k - 1] ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}` : '')).join(' ');
    const last = S.final;
    el.innerHTML = `<svg viewBox="0 0 100 200" class="mt-topsvg" aria-hidden="true">
      <rect x="0" y="0" width="100" height="200" fill="#e9eef3"/>
      ${RINGS.slice().reverse().map((R, k) => `<circle cx="${X(0)}" cy="${Y(0)}" r="${R * 20}" fill="${['#1f6feb', '#ffffff', '#c62828', '#ffffff'][k]}"/>`).join('')}
      <line x1="0" x2="100" y1="${Y(0)}" y2="${Y(0)}" stroke="#1b2430" stroke-width=".4"/>
      <line x1="${X(0)}" x2="${X(0)}" y1="0" y2="200" stroke="#1b2430" stroke-width=".4"/>
      <line x1="0" x2="100" y1="${Y(TEE_TO_HOG)}" y2="${Y(TEE_TO_HOG)}" stroke="#c62828" stroke-width="1.6"/>
      <path d="${path}" fill="none" stroke="#0f141a" stroke-width="1.2" stroke-linejoin="round"/>
      ${last ? `<circle cx="${X(last.x)}" cy="${Y(last.y)}" r="${0.1455 * 20}" fill="#FFD618" stroke="#0f141a" stroke-width=".6"/>` : ''}
    </svg>`;
  }
  // valores en el momento actual (marca de tiempo en las gráficas)
  function live() {
    const ms = player.currentTime * 1000;
    q('[data-detail]')?.querySelectorAll('.mt-chart').forEach(el => {
      const ph = el.querySelector('[data-ph]'); if (!ph) return;
      const x = (ms - el.dataset.t0) / (el.dataset.t1 - el.dataset.t0 || 1) * 100;
      ph.setAttribute('x1', x); ph.setAttribute('x2', x); ph.style.display = x < 0 || x > 100 ? 'none' : '';
    });
  }

  async function editLabels(s) {
    const lb = s.labels || {}, none = [{ value: '', label: '—' }];
    let fields;
    if (isStone) {
      const ath = await athletes.list();
      fields = [
        { name: 'deportista', label: 'Deportista que lanza', type: 'select', value: lb.deportista || '', options: [...none, ...ath.map(a => ({ value: a.name, label: a.name }))], hint: ath.length ? '' : 'Añade deportistas en Biomecánica para elegirlos aquí.' },
        { name: 'tipo', label: 'Tipo de tiro', type: 'select', value: lb.tipo || '', options: [...none, ...SHOT_TYPES.map(t => ({ value: t, label: t }))] },
        { name: 'rot', label: 'Rotación', type: 'select', value: lb.rot || '', options: [...none, ...ROTATIONS.map(t => ({ value: t, label: t }))] },
        { name: 'notas', label: 'Notas', value: lb.notas || '' }
      ];
    } else {
      fields = [
        { name: 'end', label: 'End', type: 'select', value: lb.end || '', options: [...none, ...ENDS.map(e => ({ value: e, label: e === 'Extra' ? 'Extra' : 'End ' + e }))] },
        { name: 'piedra', label: 'Piedra (1–8)', type: 'select', value: lb.piedra || '', options: [...none, ...Array.from({ length: 8 }, (_, k) => ({ value: String(k + 1), label: `Piedra ${k + 1} · ${positionOf(k + 1)}` }))] },
        { name: 'equipo', label: 'Equipo', value: lb.equipo || '' },
        { name: 'jugador', label: 'Jugador o jugadora', value: lb.jugador || '' },
        { name: 'tipo', label: 'Tipo de tiro', type: 'select', value: lb.tipo || '', options: [...none, ...SHOT_TYPES.map(t => ({ value: t, label: t }))] },
        { name: 'rot', label: 'Rotación', type: 'select', value: lb.rot || '', options: [...none, ...ROTATIONS.map(t => ({ value: t, label: t }))] },
        { name: 'nota', label: 'Puntuación (0–4; 5 = tiro excepcional, cuenta como 4)', type: 'select', value: lb.nota ?? '', options: [...none, ...[0, 1, 2, 3, 4, 5].map(k => ({ value: String(k), label: String(k) }))] },
        { name: 'notas', label: 'Notas (solo lo excepcional)', value: lb.notas || '' }
      ];
    }
    const r = await fieldSheet(isStone ? 'Datos del lanzamiento' : 'Datos del tiro', fields);
    if (!r) return;
    for (const k in r) if (typeof r[k] === 'string') r[k] = r[k].trim();
    const saved = await shotsDb.save({ ...s, labels: { ...lb, ...r } });
    list = list.map(x => (x.id === s.id ? saved : x));
    paintShots(); paintDetail(); toast('Datos guardados', { type: 'success' });
  }

  // Elegir el tiro de Stats Curling al que corresponde este tiro analizado
  async function linkStats(s) {
    const S = readStats();
    if (!S || !S.shots.length) {
      toast(S ? 'El partido abierto en Stats Curling aún no tiene tiros apuntados.' : 'No encuentro Stats Curling en este móvil. Las dos apps tienen que estar publicadas en la misma cuenta y haberse abierto en este navegador.', { type: 'error', ms: 8000 });
      return;
    }
    const items = S.shots.map((x, i) => ({ x, i })).reverse();
    const r = await actions(`Stats Curling · ${S.info?.partido || 'partido abierto'}`, items.slice(0, 80).map(({ x, i }) => ({ id: String(i), label: statsShotLabel(S, x), icon: 'link' })));
    if (r == null) return;
    const x = S.shots[+r], lb = s.labels || {};
    if (lb.statsKey) removeLink(lb.statsKey);
    const saved = await shotsDb.save({ ...s, labels: { ...lb, ...labelsFromStats(S, x), notas: lb.notas || '' } });
    list = list.map(y => (y.id === s.id ? saved : y));
    paintShots(); paintDetail();
    toast('Tiro vinculado: Stats Curling ya ve su fuerza y su barrido', { type: 'success', ms: 5000 });
  }

  // ---------- Interacción sobre el vídeo ----------
  const cv = player.canvas;
  const toNorm = e => { const b = cv.getBoundingClientRect(), r = player.rect(); return [(e.clientX - b.left - r.x) / r.w, (e.clientY - b.top - r.y) / r.h]; };
  function capture(on) {
    // el vídeo entero a la vista, por debajo de la cabecera fija (si no, la parte de arriba queda tapada)
    if (on) { const hh = root.querySelector('.header')?.getBoundingClientRect().bottom || 0, top = player.stage.getBoundingClientRect().top; if (top < hh || top > innerHeight * 0.5) { player.stage.style.scrollMarginTop = Math.max(0, hh) + 'px'; player.stage.scrollIntoView({ block: 'start', behavior: 'instant' }); } }
    cv.style.pointerEvents = on ? 'auto' : 'none'; cv.style.touchAction = on ? 'none' : 'auto';
    q('[data-stage]').classList.toggle('is-drawing', on);
    for (const [ev, fn] of [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onCancel]]) cv[on ? 'addEventListener' : 'removeEventListener'](ev, fn);
  }
  function stopInteraction() { if (!interaction) return; capture(false); interaction = null; draft = null; calibPts = []; hint(null); player.redraw(); }
  let fixShot = null;
  function startSeed(s = null) {
    stopInteraction(); player.pause(); fixShot = s; interaction = 'seed'; capture(true); player.redraw();
    hint(s ? 'Corregir piedra: toca el centro de la piedra en este fotograma y arrastra hasta su borde. La app vuelve a seguirla desde aquí.' : `Nuevo ${T.shot.toLowerCase()}: toca el centro de la piedra y, sin soltar, arrastra hasta su borde.`, stopInteraction);
  }
  function startCalib() {
    stopInteraction(); player.pause(); interaction = 'calib'; calibPts = []; capture(true); player.redraw(); calibHint();
  }
  const calibHint = () => hint(`Calibrar calle: toca ${CALIB_POINTS[calibPts.length].label}. Paso ${calibPts.length + 1} de 4.`, stopInteraction);
  function onDown(e) {
    e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (er) { /* puntero ya suelto */ }
    const [x, y] = toNorm(e);
    if (interaction === 'seed') { draft = { x, y, r: 0, down: true }; player.redraw(); }
    if (interaction === 'calib') { calibPts.push([x, y]); player.redraw(); }
  }
  function onMove(e) {
    if (interaction === 'seed' && draft?.down) { const [x, y] = toNorm(e), r = player.rect(); draft.r = Math.hypot((x - draft.x) * r.w, (y - draft.y) * r.h) / r.w; player.redraw(); }
  }
  async function onUp() {
    if (interaction === 'seed' && draft?.down) {
      const d = draft; draft = null;
      if (d.r < 0.008) { d.r = 0.025; toast('He supuesto el tamaño de la piedra. Para más precisión, marca arrastrando hasta su borde.', { ms: 5000 }); }
      const seed = { t: player.currentTime, x: d.x, y: d.y, r: d.r }, s = fixShot;
      capture(false); interaction = null; hint(null);
      runShot(seed, s);
    }
    if (interaction === 'calib') {
      if (calibPts.length < 4) { calibHint(); return; }
      const pts = calibPts.slice(), c = makeCalibration(pts, player.vw / player.vh);
      capture(false); interaction = null; calibPts = []; hint(null);
      if (!c) { toast('No he podido calibrar con esos puntos. Repite tocándolos con cuidado.', { type: 'error' }); return; }
      m = await matches.save({ ...m, calib: { pts, aspect: player.vw / player.vh } }); CAL = cal(); sumCache.clear(); showSheet = true;
      paintPanel(); paintShots(); paintDetail(); player.redraw();
      toast('Calle calibrada. Comprueba que las líneas azules coinciden con la casa y la línea roja con la hog.', { type: 'success', ms: 7000 });
    }
  }
  function onCancel() { draft = null; player.redraw(); }

  // ---------- Tareas largas ----------
  async function longTask(title, job, { canFinish = false } = {}) {
    if (running) return;
    running = new AbortController(); stopRef = { stop: false };
    const P = q('[data-panel]');
    P.innerHTML = `<div class="ai__head"><h2 class="t-sm ai__title">${icon('sparkles')}${esc(title)}</h2></div>
      <p class="t-xs" data-prog role="status">Preparando…</p>
      <div class="progress" role="progressbar" aria-label="Progreso del análisis" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-bar style="width:0%"></span></div>
      <div class="ai__row">${canFinish ? '<button class="btn btn--secondary btn--sm" data-finish>Terminar aquí</button>' : ''}<button class="btn btn--secondary btn--sm" data-cancel>Cancelar</button></div>
      <p class="t-xs t-muted">Si sales de esta pantalla, se cancela.</p>`;
    P.querySelector('[data-cancel]').onclick = () => running?.abort();
    const fin = P.querySelector('[data-finish]'); if (fin) fin.onclick = () => { stopRef.stop = true; fin.disabled = true; };
    const prog = P.querySelector('[data-prog]'), bar = P.querySelector('[data-bar]'), pb = P.querySelector('.progress');
    try {
      const msg = await job(running.signal, (p, s) => { if (s) prog.textContent = s; bar.style.width = Math.round(p * 100) + '%'; pb.setAttribute('aria-valuenow', Math.round(p * 100)); });
      running = null; paintPanel(); if (msg) toast(msg.text, { type: msg.type || 'success', ms: 6000 });
    } catch (e) {
      running = null; paintPanel();
      if (e.name === 'AbortError') toast('Análisis cancelado'); else { console.warn(e); toast('No he podido terminar el análisis de este tiro.', { type: 'error' }); }
    }
  }
  const runShot = (seed, fix) => longTask(fix ? 'Volviendo a seguir la piedra' : 'Analizando el tiro', async (signal, onProgress) => {
    const res = await analyzeShot(blob, seed, { fps: player.fps, fixed: !!m.fixed, signal, onProgress, stopRef, tape: m.tape || null });
    let rec;
    if (fix) {
      // se conserva lo anterior al fotograma corregido y se sustituye lo demás
      const cut = Math.round(seed.t * 1000), keep = fix.times.map((t, i) => (t < cut - 5 ? i : -1)).filter(i => i >= 0);
      const pick = (a, b) => [...keep.map(i => a[i]), ...b];
      rec = await shotsDb.save({ ...fix, times: pick(fix.times, res.times), pts: pick(fix.pts, res.pts), lines: pick(fix.lines, res.lines), sweep: { izq: pick(fix.sweep.izq, res.sweep.izq), der: pick(fix.sweep.der, res.sweep.der) }, brooms: { izq: pick(fix.brooms?.izq || fix.times.map(() => null), res.brooms.izq), der: pick(fix.brooms?.der || fix.times.map(() => null), res.brooms.der) }, ...(res.tape ? { tape: pick(fix.tape || fix.times.map(() => null), res.tape) } : {}), sweepers: null, end: res.end });
      list = list.map(x => (x.id === fix.id ? rec : x));
    } else {
      rec = await shotsDb.save({ match_id: id, seed, ...res, labels: {} });
      list = [...list, rec].sort((a, b) => a.t0 - b.t0);
    }
    sumCache.clear();
    select(rec.id, false);
    const S = sumOf(rec), n = list.indexOf(rec) + 1;
    const parts = [S.hog ? `hog a hog ${fmt(S.hog.dt)} s` : '', S.backHog ? `back line–hog ${fmt(S.backHog.dt)} s` : '', !isStone && (S.izq || S.der) ? 'barrido medido' : '', S.rot && S.rot.total ? `≈${fmt(S.rot.est, 1)} vueltas` : '', S.final && S.direction === 'se acerca' ? `se para a ${Math.round(S.final.dist * 100)} cm del botón` : ''].filter(Boolean);
    return { text: `${T.shot} ${n} analizado (fin: ${res.end})${parts.length ? ': ' + parts.join(', ') : ''}.` };
  }, { canFinish: true });
  const runSweepers = s => longTask('Analizando los barredores', async (signal, onProgress) => {
    const sw = await analyzeSweepers(blob, s, { signal, onProgress });
    const saved = await shotsDb.save({ ...s, sweepers: sw });
    list = list.map(x => (x.id === s.id ? saved : x)); paintDetail();
    const SS = sweeperSummary(sw), found = SS.izq.n + SS.der.n;
    return found ? { text: 'Barredores analizados: inclinación del tronco y ángulo del palo en la ficha' } : { text: 'No he encontrado a los barredores junto a la piedra en este tiro', type: 'info' };
  });
  const runCuts = () => longTask('Buscando cambios de plano', async (signal, onProgress) => {
    const cuts = await findCuts(blob, { signal, onProgress });
    m = await matches.save({ ...m, cuts }); setMarkers();
    return { text: cuts.length ? `${cuts.length} cambios de plano marcados en la barra del vídeo` : 'No hay cambios de plano: parece una sola toma' };
  });

  // ---------- Exportar ----------
  function drawPanel(c, o, s, S, t) {
    const W = o.rect.w, fs = Math.max(13, Math.round(W * 0.022)), ms = t * 1000;
    const near = l => { let b = null; for (const x of l) if (Math.abs(x.t - ms) <= 400) b = x.f; return b; };
    const lines = [];
    if (S.hog) lines.push(ms < S.hog.t1 ? 'Hog a hog: esperando el cruce' : ms < S.hog.t2 ? `Hog a hog: ${fmt((ms - S.hog.t1) / 1000, 1)} s…` : `Hog a hog: ${fmt(S.hog.dt)} s · media ${fmt(S.hog.v)} m/s`);
    else if (S.crossings[0] && ms >= S.crossings[0].t) lines.push(`Hog cruzado en ${fmtT(S.crossings[0].t)}`);
    if (S.backHog && ms >= S.backHog.t1) lines.push(ms < S.backHog.t2 ? `Back line a hog: ${fmt((ms - S.backHog.t1) / 1000, 1)} s…` : `Back line a hog: ${fmt(S.backHog.dt)} s`);
    if (CAL) { const st = sheetTrack(s, CAL); let i = -1; s.times.forEach((x, k) => { if (x <= ms + 20) i = k; }); if (i >= 0 && st.speed[i] != null) lines.push(`Fuerza: ${fmt(st.speed[i])} m/s`); }
    if (S.rot && S.rot.total) lines.push(`Vueltas: ${fmt(Math.max(0, (ms - S.rot.times[0]) / 1000 * S.rot.rps), 1)}`);
    const a = near(S.sweep.izq), b = near(S.sweep.der);
    if (!isStone) lines.push(`Barrido (ciclos/s) · izq. ${a ? fmt(a, 1) : '—'} · der. ${b ? fmt(b, 1) : '—'}`);
    c.save(); c.font = `700 ${fs}px system-ui, sans-serif`; c.textBaseline = 'top';
    const w = Math.max(...lines.map(l => c.measureText(l).width)) + fs * 1.2;
    c.fillStyle = 'rgba(15,20,26,.75)'; c.fillRect(0, 0, w, lines.length * fs * 1.45 + fs * 0.6);
    lines.forEach((l, k) => { c.fillStyle = k === 0 ? '#FFD618' : '#fff'; c.fillText(l, fs * 0.6, fs * 0.45 + k * fs * 1.45); });
    c.restore();
  }
  async function exportShot(s) {
    if (!exportSupported()) { toast('Este navegador no puede crear vídeos. Necesitas Safari de iOS 17 o posterior, o Chrome.', { type: 'error', ms: 7000 }); return; }
    const S = sumOf(s), ctrl = new AbortController(), n = list.indexOf(s) + 1;
    let setP, finish;
    sheet(`<div class="pad stack" data-box><h2 class="t-lg">Exportando el tiro ${n}…</h2><div class="progress"><span data-bar style="width:0%"></span></div><span class="t-sm t-muted num" data-pct>0 %</span>
      <div class="sheet__buttons"><button class="btn btn--secondary" data-cancel>Cancelar</button></div></div>`, (el, close) => {
      el.querySelector('[data-cancel]').onclick = () => { ctrl.abort(); close('cancel'); };
      setP = p => { el.querySelector('[data-bar]').style.width = p * 100 + '%'; el.querySelector('[data-pct]').textContent = Math.round(p * 100) + ' %'; };
      finish = (html, bind) => { el.querySelector('[data-box]').innerHTML = html; bind?.(el, close); };
    }, { label: 'Exportar vídeo del tiro' });
    try {
      const ov = (c, o, t) => { if (CAL && m.fixed) drawSheet(c, o, CAL); drawShot(c, o, s, t, { trail: !!m.fixed }); drawPanel(c, o, s, S, t); };
      const res = await exportMp4({ blob, meta: v, anns: [], overlay: ov, start: Math.max(0, s.t0 - 1), end: s.times[s.times.length - 1] / 1000 + 1.5, rate: 1, onProgress: p => setP?.(p), signal: ctrl.signal });
      const name = `${(m.title || 'partido').replace(/[^\w\-áéíóúñü ]/gi, '').trim().replace(/\s+/g, '_')}_tiro${n}.mp4`;
      finish(`<h2 class="t-lg">Vídeo del tiro listo</h2><div class="sheet__buttons"><button class="btn btn--secondary" data-close>Cerrar</button><button class="btn btn--primary" data-share>${icon('share-2')}Compartir</button></div>`, (el, close) => {
        el.querySelector('[data-close]').onclick = () => close('ok');
        el.querySelector('[data-share]').onclick = async () => { const r = await shareFile(res.blob, name); if (r === 'downloaded') toast('Vídeo descargado', { type: 'success' }); };
      });
    } catch (e) {
      if (e.name === 'AbortError') { toast('Exportación cancelada'); return; }
      console.error(e);
      finish?.(`<h2 class="t-lg">No se ha podido exportar</h2><p class="t-muted" style="margin:0">${esc(e.message || e)}</p><div class="sheet__buttons"><button class="btn btn--primary" data-close>Cerrar</button></div>`, (el, close) => { el.querySelector('[data-close]').onclick = () => close('err'); });
    }
  }
  async function exportCsv() {
    const cell = x => { const s = x == null ? '' : String(x); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const f = (v, d = 2) => (v == null || !isFinite(v) ? '' : fmt(v, d));
    const base = [T.shot, 'Inicio (s)'];
    const labelsHead = isStone ? ['Deportista', 'Tipo', 'Rotación'] : ['Vinculado a Stats Curling', 'End', 'Piedra', 'Posición', 'Equipo', 'Jugador', 'Tipo', 'Rotación', 'Puntuación'];
    const dataHead = ['Hog a hog (s)', 'Fuerza media hog-hog (m/s)', 'Back line a hog (s)', 'Fuerza en el hog (m/s)', 'Fuerza máxima (m/s)', 'Distancia al botón (cm)', 'Dentro de la casa',
      ...(m.tape ? ['Vueltas completas vistas', 'Vueltas por segundo', 'Vueltas en el tramo (aprox.)', 'Vueltas entre hogs (aprox.)'] : []),
      ...(!isStone ? ['Barrido izq. (s)', 'Frecuencia izq. (ciclos/s)', 'Barrido der. (s)', 'Frecuencia der. (ciclos/s)', 'Escoba–piedra izq. (cm, aprox.)', 'Escoba–piedra der. (cm, aprox.)', 'Tronco izq. (°)', 'Tronco der. (°)', 'Palo izq. (°)', 'Palo der. (°)'] : []),
      'Fin del seguimiento', 'Notas'];
    const rows = list.map((s, i) => {
      const S = sumOf(s), lb = s.labels || {}, SW = sweeperSummary(s.sweepers);
      const L = isStone ? [lb.deportista, lb.tipo, lb.rot] : [lb.statsKey ? 'Sí' : 'No', lb.end, lb.piedra, positionOf(+lb.piedra), lb.equipo, lb.jugador, lb.tipo, lb.rot, lb.nota];
      const Dd = [f(S.hog?.dt), f(S.hog?.v), f(S.backHog?.dt), f(S.hogLocal?.v), f(S.vmax), S.final && S.direction === 'se acerca' ? Math.round(S.final.dist * 100) : '', S.final && S.direction === 'se acerca' ? (S.inHouse ? 'Sí' : 'No') : '',
        ...(m.tape ? [S.rot ? S.rot.total : '', S.rot?.rps ? fmt(S.rot.rps, 2) : '', S.rot?.est ? fmt(S.rot.est, 1) : '', S.rot?.betweenHogs != null ? fmt(S.rot.betweenHogs, 1) : ''] : []),
        ...(!isStone ? [f(S.izq?.secs, 1), f(S.izq?.mean, 1), f(S.der?.secs, 1), f(S.der?.mean, 1), S.brooms.izq ?? '', S.brooms.der ?? '', SW?.izq.trunk != null ? Math.round(SW.izq.trunk) : '', SW?.der.trunk != null ? Math.round(SW.der.trunk) : '', SW?.izq.stick != null ? Math.round(SW.izq.stick) : '', SW?.der.stick != null ? Math.round(SW.der.stick) : ''] : []),
        S.end, lb.notas];
      return [i + 1, fmt(s.t0, 2), ...L, ...Dd].map(cell).join(';');
    });
    const meta = [`${isStone ? 'Sesión' : 'Partido'};${cell(m.title)}`, `Lugar;${cell(m.place || '')}`, `Calle;${cell(m.calle || '')}`, `Fecha;${cell(m.date || '')}`, ''];
    const csv = '\ufeff' + [cell(CREDIT_CSV), 'Lab Curling', ...meta, [...base, ...labelsHead, ...dataHead].map(cell).join(';'), ...rows].join('\r\n');
    const name = `${(m.title || (isStone ? 'sesion' : 'partido')).replace(/[^\w\-áéíóúñü ]/gi, '').trim().replace(/\s+/g, '_')}_${isStone ? 'lanzamientos' : 'tiros'}.csv`;
    const r = await shareFile(new Blob([csv], { type: 'text/csv' }), name);
    if (r === 'downloaded') toast('Tabla descargada (se abre con Excel)', { type: 'success' });
  }

  // ---------- Opciones del partido ----------
  q('[data-more]').onclick = async () => {
    const r = await actions(isStone ? 'Opciones de la sesión' : 'Opciones del partido', [
      { id: 'edit', label: isStone ? 'Datos de la sesión' : 'Datos del partido', icon: 'tag' },
      ...(m.fixed ? [{ id: 'calib', label: m.calib ? 'Calibrar la calle de nuevo' : 'Calibrar la calle', icon: 'ruler' }] : [{ id: 'cuts', label: 'Buscar cambios de plano', icon: 'film' }]),
      { id: 'csv', label: `Exportar tabla de ${T.shot.toLowerCase()}s`, icon: 'download' },
      { id: 'del', label: isStone ? 'Borrar la sesión' : 'Borrar el partido', icon: 'trash-2', danger: true }
    ]);
    if (r === 'edit') {
      const d = await matchForm(m); if (!d) return;
      m = await matches.save({ ...m, title: d.title.trim(), place: d.place.trim(), calle: d.calle, date: d.date, ...(isStone ? { tape: d.tape || null } : { fixed: d.fixed }) });
      root.querySelector('h1').textContent = m.title; sumCache.clear(); paintPanel(); paintShots(); paintDetail(); player.redraw(); toast('Datos guardados', { type: 'success' });
    }
    if (r === 'calib') startCalib();
    if (r === 'cuts') runCuts();
    if (r === 'csv') exportCsv();
    if (r === 'del' && await confirmSheet(isStone ? '¿Borrar la sesión?' : '¿Borrar el partido?', `Se borran el vídeo y ${list.length === 1 ? '1 ' + T.shot.toLowerCase() : list.length + ' ' + T.shot.toLowerCase() + 's'}. No se puede deshacer.`, { ok: 'Borrar', danger: true })) {
      list.forEach(x => x.labels?.statsKey && removeLink(x.labels.statsKey));
      await matches.remove(id); toast(isStone ? 'Sesión borrada' : 'Partido borrado'); location.hash = T.back;
    }
  };

  paintPanel(); paintShots(); paintDetail();
  return () => {
    running?.abort(); stopInteraction(); offT(); controls.destroy();
    player.overlays = player.overlays.filter(f => f !== overlay); player.destroy();
  };
}
