// Piedra y barrido: sesión de lanzamientos grabados con la cámara en el hack contrario.
// Calibración de 6 puntos, un toque en la piedra al soltarla y la app hace el resto.
import { videos, matches, shots as shotsDb, athletes } from './db.js';
import { readVideo, pickFiles } from './media.js';
import { Player, mountControls } from './player.js';
import { SHOT_TYPES, ROTATIONS, RINGS } from './match.js';
import { analyzeThrow, summarizeThrow, throwTrack, makeCalib6, CALIB6, PISTA, STONE_R, followView, drawPista, drawThrow, sideTxt, latOf, TAPE_COLORS, tapeOf, formatIssue, formatIssueText } from './piedra.js';
import { analyzeSweepers, sweeperSummary } from './pose.js';
import { exportMp4, exportSupported } from './export.js';
import { esc, toast, actions, confirmSheet, fieldSheet, sheet, shareFile, emptyState } from './ui.js';
import { icon } from './icons.js';
import { liveRecord, liveSupported } from './directo.js';

const CALLES = ['A', 'B', 'C', 'D', 'E', 'F'].map(c => ({ value: c, label: 'Calle ' + c }));
const fmt = (n, d = 2) => (n == null || !isFinite(n) ? '—' : n.toFixed(d).replace('.', ','));
const fmtT = ms => fmt(ms / 1000, 2) + ' s';
const CREDIT_CSV = '© 2026 Mikel Unanue. Todos los derechos reservados. Prohibido compartir esta aplicación, su enlace o sus documentos sin el consentimiento del autor.';
const MODES = { piedra: 'Sin barredores', barrido: 'Con barredores' };
const toBtn = cm => sideTxt(cm);          // «12 cm a la derecha» (como se ve en la cámara)
const mFromHog = Y => Y - PISTA.HOG_FAR;  // metros por detrás de la hog lejana

// ---------- Nueva sesión ----------
const sessionForm = (m = {}) => fieldSheet(m.id ? 'Datos de la sesión' : 'Nueva sesión', [
  { name: 'title', label: 'Sesión', value: m.title || '', hint: 'Por ejemplo: Draws de dentro, grupo nacional' },
  { name: 'place', label: 'Lugar (opcional)', value: m.place || '', hint: 'Por ejemplo: Jaca' },
  { name: 'calle', label: 'Calle', type: 'select', value: m.calle || 'A', options: CALLES },
  { name: 'date', label: 'Fecha', type: 'date', value: (m.date || new Date().toISOString()).slice(0, 10) },
  ...(m.id ? [] : [{ name: 'source', label: 'Vídeos', type: 'select', value: 'files', options: [{ value: 'files', label: 'Elegir vídeos ya grabados' }, ...(liveSupported() ? [{ value: 'live', label: 'Grabar en directo con la cámara' }] : [])] }]),
  { name: 'tape', label: 'Color de la tira', type: 'select', value: m.tape || 'amarillo', options: Object.entries(TAPE_COLORS).map(([value, c]) => ({ value, label: c.label })), hint: 'La cinta pegada en la banda de la piedra. Elige un color distinto del asa para que no se confundan.' }
], {
  ok: m.id ? 'Guardar' : 'Continuar',
  validate: d => !d.title.trim() ? { title: 'Escribe un nombre para la sesión.' } : null
});

// Guarda vídeos de lanzamientos (todos con la misma cámara) y devuelve sus ids
async function importVideos(files, title) {
  const ids = [];
  for (let k = 0; k < files.length; k++) {
    const f = files[k];
    toast(files.length > 1 ? `Preparando el vídeo ${k + 1} de ${files.length}…` : 'Preparando el vídeo…', { ms: 2500 });
    try {
      const info = await readVideo(f);
      const v = await videos.create({ kind: 'partido', title: `${title} · ${f.name || 'vídeo ' + (k + 1)}`, fps: info.fps, duration_ms: info.duration_ms, width: info.width, height: info.height, thumb: info.thumb, size: f.size, source: 'imported' }, f);
      ids.push(v.id);
    } catch (e) {
      console.error(e);
      toast(e.name === 'QuotaExceededError' ? 'No hay espacio suficiente para más vídeos. Prueba con trozos más cortos.' : `El vídeo ${f.name || k + 1} no se puede abrir. Prueba con un .MP4 o .MOV.`, { type: 'error', ms: 7000 });
      if (e.name === 'QuotaExceededError') break;
    }
  }
  return ids;
}

export async function newPiedra() {
  const r = await sessionForm({});
  if (!r) return null;
  const base = { section: 'piedra', setup: 'hack', title: r.title.trim(), place: r.place.trim(), calle: r.calle, date: r.date, fixed: true, tape: r.tape || 'amarillo' };
  if (r.source === 'live') {
    // sesión sin vídeos todavía: se abre la cámara al entrar
    const m = await matches.save({ ...base, video_id: null, video_ids: [] });
    try { sessionStorage.setItem('labPiedraLive:' + m.id, '1'); } catch (e) { /* sin almacenamiento */ }
    return m;
  }
  const files = await pickFiles({ multiple: true });
  if (!files?.length) return null;
  const ids = await importVideos(files, r.title.trim());
  if (!ids.length) return null;
  return await matches.save({ ...base, video_id: ids[0], video_ids: ids });
}

// ---------- Pantalla de la sesión ----------
// La sesión tiene una sola calibración (la cámara no se mueve) y uno o varios vídeos de lanzamientos.
// Al cambiar de vídeo se vuelve a montar la pantalla con el vídeo elegido.
export async function renderPiedra(id) {
  let inner = null, alive = true;
  const go = async (vid, selId) => {
    try { inner?.(); } catch (e) { console.warn(e); }
    inner = null; if (!alive) return;
    inner = await screen(id, vid, selId, go);
  };
  await go(null, null);
  return () => { alive = false; try { inner?.(); } catch (e) { console.warn(e); } };
}
const vidsOf = m => [...new Set([m.video_id, ...(m.video_ids || [])].filter(Boolean))];

async function screen(id, wantVid, wantSel, go) {
  const root = document.getElementById('app');
  let m = await matches.get(id);
  const VIDS = vidsOf(m), lastKey = 'labPiedraVid:' + id;
  const goLive = async () => {
    document.querySelectorAll('video').forEach(x => x.pause());
    const cal = m.calib6 ? makeCalib6(m.calib6.pts, m.calib6.aspect) : null;
    const ids = await liveRecord({ cal, title: m.title, first: VIDS.length + 1 });
    if (!ids.length) return false;
    m = await matches.get(id);
    const all = [...new Set([...vidsOf(m), ...ids])];
    m = await matches.save({ ...m, video_id: all[0], video_ids: all });
    go(ids[0], null);
    return true;
  };
  const wantLive = (() => { try { const k = 'labPiedraLive:' + id, x = sessionStorage.getItem(k); sessionStorage.removeItem(k); return !!x; } catch (e) { return false; } })();
  if (!VIDS.length) {
    root.dataset.theme = 'dark'; document.documentElement.dataset.theme = 'dark';
    root.innerHTML = `<header class="header header--dark"><a class="ibtn" href="#/piedra" aria-label="Volver">${icon('chevron-left')}</a><h1 class="t-sm header__title truncate" style="font-weight:700">${esc(m.title)}</h1><span></span></header>` +
      emptyState('video', 'Sesión sin vídeos', 'Graba los lanzamientos en directo con la cámara del móvil o añade vídeos ya grabados.',
        `${liveSupported() ? `<button class="btn btn--primary" data-live>${icon('video')}Grabar en directo</button>` : ''}<button class="btn btn--secondary" data-addfirst>${icon('plus')}Añadir vídeos</button>`);
    const lb = root.querySelector('[data-live]'); if (lb) lb.onclick = goLive;
    root.querySelector('[data-addfirst]').onclick = async () => {
      const files = await pickFiles({ multiple: true }); if (!files?.length) return;
      const ids = await importVideos(files, m.title); if (!ids.length) return;
      m = await matches.save({ ...m, video_id: ids[0], video_ids: ids }); go(ids[0], null);
    };
    if (wantLive && liveSupported()) setTimeout(goLive, 50);
    return () => {};
  }
  let curVid = wantVid || (() => { try { return sessionStorage.getItem(lastKey); } catch (e) { return null; } })();
  if (!VIDS.includes(curVid)) curVid = VIDS[0];
  try { sessionStorage.setItem(lastKey, curVid); } catch (e) { /* sin almacenamiento */ }
  const vidN = VIDS.indexOf(curVid) + 1;
  const v = await videos.get(curVid), blob = v && await videos.blob(v.id);
  root.dataset.theme = 'dark'; document.documentElement.dataset.theme = 'dark';
  const head = t => `<header class="header header--dark"><a class="ibtn" href="#/piedra" aria-label="Volver">${icon('chevron-left')}</a>
      <h1 class="t-sm header__title truncate" style="font-weight:700">${esc(t)}</h1>
      <button class="ibtn" data-more aria-label="Opciones de la sesión">${icon('ellipsis-vertical')}</button></header>`;
  if (!blob) { root.innerHTML = head(m.title) + emptyState('cloud-off', 'No encuentro el vídeo de esta sesión', 'Puede que venga de una copia sin vídeos.'); return; }
  root.innerHTML = head(m.title) + `
    <div class="viewer">
      <div class="viewer__stage"><div data-stage></div><span class="frame-info num" data-finfo aria-hidden="true"></span></div>
      <div class="viewer__side">
        <div class="aihint" data-hint role="status" hidden></div>
        <div data-controls></div>
        <section class="ai card" data-panel aria-label="Piedra y barrido"></section>
        <section class="ai card" data-detail aria-label="Ficha del lanzamiento" hidden></section>
        <section class="mt-shots" data-shots aria-label="Lanzamientos"></section>
      </div>
    </div>`;
  const q = s => root.querySelector(s);
  const player = new Player(q('[data-stage]'), { blob, meta: v });
  try { await player.ready; } catch (e) { q('[data-stage]').innerHTML = emptyState('triangle-alert', 'No puedo reproducir este vídeo', 'Este formato no se puede abrir en este navegador.'); }
  const controls = mountControls(q('[data-controls]'), player);

  let list = await shotsDb.byMatch(id);
  const vidOf = s => s.video_id || m.video_id;
  const order = () => { list.sort((a, b) => (VIDS.indexOf(vidOf(a)) - VIDS.indexOf(vidOf(b))) || (a.t0 - b.t0)); };
  order();
  let sel = null, running = null, stopRef = null, interaction = null, calibPts = [], tap = null, pendingMode = 'piedra', fixShot = null;
  let showTrail = true, showLines = true, follow = true, fmtIssue = null;
  const mkCal = () => (m.calib6 ? makeCalib6(m.calib6.pts, m.calib6.aspect) : null);
  const aspectOff = () => m.calib6 && player.vw && Math.abs(player.vw / player.vh - m.calib6.aspect) > 0.02;
  let CAL = mkCal();
  const cache = new Map();
  const sumOf = s => { const k = s.id + (s.updated_at || '') + (m.calib6 ? JSON.stringify(m.calib6.pts) : ''); if (!cache.has(k)) cache.set(k, summarizeThrow(s, CAL)); return cache.get(k); };
  const selShot = () => list.find(x => x.id === sel && vidOf(x) === curVid) || null;

  // zoom virtual: sigue a la piedra del lanzamiento elegido
  const updView = () => { const s = selShot(); player.setView(follow && s && !interaction ? followView(s, player.currentTime) : null); };
  const offT = player.on('time', () => { q('[data-finfo]').textContent = `${player.currentTime.toFixed(2).replace('.', ',')} s`; updView(); live(); });

  // ---------- Capa sobre el vídeo ----------
  const overlay = (c, o, t) => {
    if (CAL && showLines) drawPista(c, o, CAL);
    for (const s of list) if (vidOf(s) === curVid && (s.id === sel || !sel)) drawThrow(c, o, s, t, { trail: showTrail, active: s.id === sel });
    const r = o.rect;
    if (interaction === 'calib') {
      c.save();
      calibPts.forEach(([x, y], k) => { const p = [r.x + x * r.w, r.y + y * r.h]; c.beginPath(); c.arc(p[0], p[1], 7, 0, Math.PI * 2); c.fillStyle = '#FFD618'; c.fill(); c.strokeStyle = '#0f141a'; c.lineWidth = 2; c.stroke(); c.fillStyle = '#0f141a'; c.font = '700 10px system-ui'; c.fillText(String(k + 1), p[0] - 3, p[1] + 4); });
      c.restore();
    }
    if (tap) loupe(c, o, tap);
  };
  player.overlays.push(overlay);
  // Lupa: muestra ampliado lo que hay bajo el dedo, con una cruz, para colocar el punto con precisión
  function loupe(c, o, p) {
    const r = o.rect, R = 62, M = 5, k = r.w / player.vw;
    const fx = r.x + p.x * r.w, fy = r.y + p.y * r.h;
    const cx = Math.min(c.canvas.clientWidth - R - 4, Math.max(R + 4, fx)), cy = fy - R - 34 > R ? fy - R - 34 : fy + R + 34;
    const sw = 2 * R / (k * M), sx = p.x * player.vw - sw / 2, sy = p.y * player.vh - sw / 2;
    c.save();
    c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.closePath(); c.fillStyle = '#000'; c.fill(); c.clip();
    try { c.drawImage(player.video, sx, sy, sw, sw, cx - R, cy - R, 2 * R, 2 * R); } catch (e) { /* vídeo aún no listo */ }
    c.strokeStyle = '#FFD618'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx - 6, cy); c.moveTo(cx + 6, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy - 6); c.moveTo(cx, cy + 6); c.lineTo(cx, cy + R); c.stroke();
    c.restore();
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.stroke(); c.restore();
  }

  const hint = (text, onCancel, extra) => {
    const h = q('[data-hint]'); h.hidden = !text;
    h.innerHTML = text ? `<span>${esc(text)}</span>${extra || ''}${onCancel ? '<button class="btn btn--sm btn--secondary" data-hc>Cancelar</button>' : ''}` : '';
    if (text && onCancel) h.querySelector('[data-hc]').onclick = onCancel;
  };

  // ---------- Panel principal ----------
  function paintPanel() {
    const P = q('[data-panel]');
    if (running) return;
    const ok = !!CAL, precision = ok ? Math.max(2, Math.round(CAL.err * 100)) : null;
    P.innerHTML = `
      <div class="ai__head"><h2 class="t-sm ai__title">${icon('sparkles')}Piedra y barrido <span class="ai__badge">Cámara en el hack contrario</span></h2></div>
      <p class="t-xs t-muted ai__lead">${ok ? 'Para cada lanzamiento, ve al momento en que se suelta la piedra, pulsa «Nuevo lanzamiento», elige si hay barredores y toca el centro del granito.' : 'Primero calibra la pista: 6 puntos que se ven siempre desde el hack (las dos casas y las dos hog). Solo hace falta una vez por vídeo.'}</p>
      <div class="ai__row">
        <button class="btn btn--primary" data-new ${ok ? '' : 'disabled'}>${icon('circle')}Nuevo lanzamiento</button>
        <button class="btn btn--secondary btn--sm" data-calib>${icon('ruler')}${ok ? 'Calibrar de nuevo' : 'Calibrar pista'}</button>
      </div>
      ${fmtIssue ? `<p class="t-xs ai__status is-warn" data-fmtwarn>${icon('triangle-alert')}${esc(formatIssueText(fmtIssue))}</p>` : ''}
      ${ok && aspectOff() ? `<p class="t-xs ai__status is-warn">${icon('triangle-alert')}Este vídeo tiene otro formato que el de la calibración. Grábalos todos igual o calibra de nuevo.</p>` : ''}
      <p class="t-xs ai__status ${ok ? '' : 'is-warn'}">${ok ? `Pista calibrada${precision > 15 ? ` · ${icon('triangle-alert')}los puntos no encajan del todo (±${precision} cm): repite la calibración con la lupa` : ''}.` : icon('triangle-alert') + 'Sin calibrar.'}</p>
      <div class="pz-vids">
        <div class="field"><label for="pz-vid">Vídeo de la sesión</label><select class="input" id="pz-vid" data-vid>${VIDS.map((x, k) => { const n = list.filter(s => vidOf(s) === x).length; return `<option value="${x}" ${x === curVid ? 'selected' : ''}>Vídeo ${k + 1} de ${VIDS.length} · ${n ? n + (n === 1 ? ' lanzamiento' : ' lanzamientos') : 'sin analizar'}</option>`; }).join('')}</select></div>
        <button class="btn btn--secondary btn--sm" data-addvids>${icon('plus')}Añadir vídeos</button>
        ${liveSupported() ? `<button class="btn btn--secondary btn--sm" data-live>${icon('video')}Grabar en directo</button>` : ''}
      </div>
      <p class="t-xs t-muted" style="margin:0">La calibración vale para todos los vídeos de la sesión mientras la cámara no se mueva.</p>
      <div class="ai__row">
        <button class="btn btn--sm ${follow ? 'is-active' : ''}" data-follow aria-pressed="${follow}">${icon('zoom-in')}Zoom que sigue a la piedra</button>
        <button class="btn btn--sm ${showTrail ? 'is-active' : ''}" data-trail aria-pressed="${showTrail}">${icon('chart-line')}Trayectoria</button>
        ${ok ? `<button class="btn btn--sm ${showLines ? 'is-active' : ''}" data-lines aria-pressed="${showLines}">${icon('circle')}Líneas de la pista</button>` : ''}
      </div>`;
    const on = (s, f) => { const el = P.querySelector(s); if (el) el.onclick = f; };
    on('[data-new]', () => newThrow());
    on('[data-addvids]', addVideos);
    on('[data-live]', goLive);
    const vs = P.querySelector('[data-vid]'); if (vs) vs.onchange = () => go(vs.value, null);
    on('[data-calib]', startCalib);
    on('[data-follow]', () => { follow = !follow; if (follow) player.resetZoom(); paintPanel(); updView(); player.redraw(); });
    on('[data-trail]', () => { showTrail = !showTrail; paintPanel(); player.redraw(); });
    on('[data-lines]', () => { showLines = !showLines; paintPanel(); player.redraw(); });
  }

  // ---------- Lista de lanzamientos ----------
  function chipsOf(S) {
    return [S.hogHog ? `hog a hog ${fmt(S.hogHog.dt)} s` : '', S.farHog?.v ? `fuerza ${fmt(S.farHog.v)} m/s` : '',
      S.rot?.hogHog != null ? `${fmt(S.rot.hogHog, 1)} vueltas hog-hog` : '',
      S.mode === 'barrido' && S.strokes ? `${S.strokes} barridos` : '',
      S.stop ? `${Math.round(S.stop.dist * 100)} cm del botón` : ''].filter(Boolean);
  }
  function paintShots() {
    const L = q('[data-shots]');
    if (!list.length) { L.innerHTML = ''; return; }
    L.innerHTML = `<div class="mt-shots__head"><h2 class="t-sm vo-list__h">Lanzamientos (${list.length})</h2>
      <button class="btn btn--sm btn--secondary" data-csv>${icon('download')}Exportar tabla</button></div>
      <ul class="list" role="list">${list.map((s, i) => {
        const S = sumOf(s), lb = s.labels || {}, chips = chipsOf(S);
        const tag = [VIDS.length > 1 ? 'Vídeo ' + (VIDS.indexOf(vidOf(s)) + 1) : '', MODES[s.mode], lb.deportista, lb.tipo, lb.rot].filter(Boolean).join(' · ');
        return `<li><button class="row mt-shot ${s.id === sel ? 'is-sel' : ''}" data-shot="${s.id}" aria-pressed="${s.id === sel}">
          <span class="avatar num" aria-hidden="true">${i + 1}</span>
          <span class="row__body"><span class="row__name">Lanzamiento ${i + 1} · ${fmtT(s.t0 * 1000)}</span>${tag ? `<br><span class="t-xs t-muted">${esc(tag)}</span>` : ''}<br>
          <span class="t-xs">${chips.length ? chips.map(esc).join(' · ') : '<span class="t-muted">Sin datos</span>'}</span></span></button></li>`;
      }).join('')}</ul>`;
    L.querySelectorAll('[data-shot]').forEach(b => b.onclick = () => select(b.dataset.shot === sel ? null : b.dataset.shot, true));
    L.querySelector('[data-csv]').onclick = exportCsv;
  }
  function select(sid, seek) {
    const target = sid && list.find(x => x.id === sid);
    if (target && vidOf(target) !== curVid) { go(vidOf(target), sid); return; }
    sel = sid;
    const s = selShot();
    if (s && seek) { player.pause(); player.seek(s.t0 + 0.001); }
    paintShots(); paintDetail(); updView(); player.redraw();
  }

  // ---------- Ficha ----------
  function paintDetail() {
    const D = q('[data-detail]'), s = selShot();
    D.hidden = !s;
    if (!s) { D.innerHTML = ''; return; }
    const S = sumOf(s), n = list.indexOf(s) + 1, lb = s.labels || {}, isSw = s.mode === 'barrido', SW = sweeperSummary(s.sweepers);
    const rot = S.rot, sw = S.sweep || {}, TP = tapeOf(s.tapeColor || m.tape), tpName = TP.name;
    const swTxt = x => (x ? `${fmt(x.mean, 1)} ciclos/s de media (máx. ${fmt(x.max, 1)}) · ${x.strokes} barridos en ${fmt(x.secs, 1)} s${x.from != null ? ` · de ${fmt(x.from, 1)} m a ${fmt(x.to, 1)} m del botón` : ''}` : 'No se detecta');
    const broom = x => (x && (x.latCm != null || x.aheadCm != null) ? `${x.latCm != null ? toBtn(x.latCm) + ' de la piedra' : ''}${x.aheadCm != null ? ` · ${Math.round(x.aheadCm)} cm por delante` : ''}` : '—');
    const deg = a => (a == null ? '—' : Math.round(a) + '°');
    const rows = [
      ['Modo', MODES[s.mode] || '—'],
      ['Al soltarla', S.release ? `${toBtn(S.release.lat)} de la línea central · ${mFromHog(S.release.Y) > 0 ? fmt(mFromHog(S.release.Y), 1) + ' m antes de la hog' : 'ya pasada la hog'}` : '—'],
      ['Hog a hog', S.hogHog ? `${fmt(S.hogHog.dt)} s · fuerza media ${fmt(S.hogHog.v)} m/s` : 'No se ven las dos hog'],
      ['Hog de salida', S.farHog ? `${fmt(S.farHog.v)} m/s · ${toBtn(S.farHog.lat)}` : '—'],
      ['Hog de llegada', S.nearHog ? `${fmt(S.nearHog.v)} m/s · ${toBtn(S.nearHog.lat)}` : '—'],
      ['Dónde se para', S.stop ? `a ${Math.round(S.stop.dist * 100)} cm del botón (${S.stop.inHouse ? 'dentro de la casa' : 'fuera de la casa'}) · ${toBtn(S.stop.lat)}` : `No se para en la imagen (${S.end})`],
      ['Hog a parada', S.hogStop != null ? `${fmt(S.hogStop, 1)} s` : '—'],
      ['Curva', S.curl != null ? `${Math.round(Math.abs(S.curl))} cm hacia la ${S.curl > 0 ? 'derecha' : 'izquierda'} desde ${S.farHog ? 'la hog de salida' : 'la liberación'}${S.rotGuess ? ` · giro según la curva: ${S.rotGuess}` : ''}` : '—'],
      ...(!isSw ? [
        ['Vueltas hog a hog', rot?.hogHog != null ? `${fmt(rot.hogHog, 1)}${rot.estHogHog ? ' (estimado con el ritmo medido)' : ''}` : `No se ve la ${tpName}`],
        ['Vueltas hog a parada', rot?.hogStop != null ? `${fmt(rot.hogStop, 1)}${rot.estHogStop ? ' (estimado)' : ''}` : '—'],
        ['Velocidad de giro', rot?.rps ? `${fmt(rot.rps, 2)} vueltas/s · una vuelta cada ${fmt(rot.secPerTurn, 1)} s` : '—'],
        ['Tira vista', rot ? `${rot.seen} ${rot.seen === 1 ? 'vez' : 'veces'} de frente` : '—']
      ] : [
        ['Barredor izquierdo', swTxt(sw.izq)],
        ['Barredor derecho', swTxt(sw.der)],
        ['Barridos en total', S.strokes ? String(S.strokes) : '—'],
        ['Escoba izquierda', broom(sw.izq)],
        ['Escoba derecha', broom(sw.der)],
        ...(SW ? [['Barredores (IA)', `tronco izq. ${deg(SW.izq.trunk)} · der. ${deg(SW.der.trunk)} · palo izq. ${deg(SW.izq.stick)} · der. ${deg(SW.der.stick)}`]] : [])
      ]),
      ['Seguimiento', `${fmt(S.duration, 1)} s · piedra encontrada en el ${S.tracked} % · fin: ${S.end}`]
    ];
    const tags = [['Deportista', lb.deportista], ['Tipo', lb.tipo], ['Rotación', lb.rot], ['Notas', lb.notas]].filter(([, x]) => x);
    D.innerHTML = `
      <div class="ai__head"><h2 class="t-sm ai__title">${icon('flag')}Lanzamiento ${n}</h2><button class="ibtn" data-shotmore aria-label="Opciones">${icon('ellipsis-vertical')}</button></div>
      <p class="t-xs t-muted" style="margin:0">Izquierda y derecha, como se ven en la cámara.</p>
      <dl class="mt-dl">${rows.map(([a, b]) => `<div><dt class="t-xs t-muted">${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
      ${S.profile ? `<h3 class="t-xs ai__subh">Trayectoria vista desde arriba</h3><div class="pz-top" data-top role="img"></div>` : ''}
      ${S.profile ? `<h3 class="t-xs ai__subh">Fuerza (velocidad)</h3><div class="mt-chart" data-spchart role="img"></div>` : ''}
      ${!isSw && s.tape && rot?.seen ? `<h3 class="t-xs ai__subh">${tpName[0].toUpperCase() + tpName.slice(1)} (cada pico = una vuelta)</h3><div class="mt-chart" data-rotchart role="img"></div>` : ''}
      ${isSw ? `<h3 class="t-xs ai__subh">Frecuencia de barrido</h3><div class="mt-chart" data-swchart role="img"></div>` : ''}
      ${tags.length ? `<h3 class="t-xs ai__subh">Datos</h3><dl class="mt-dl mt-dl--tags">${tags.map(([a, b]) => `<div><dt class="t-xs t-muted">${esc(a)}</dt><dd>${esc(String(b))}</dd></div>`).join('')}</dl>` : ''}
      <div class="ai__row">
        <button class="btn btn--sm btn--secondary" data-labels>${icon('tag')}Datos</button>
        <button class="btn btn--sm" data-fix>${icon('move')}Corregir piedra</button>
        ${isSw ? `<button class="btn btn--sm" data-sweepers>${icon('person-standing')}Barredores (IA)</button>` : ''}
        <button class="btn btn--sm" data-export>${icon('download')}Vídeo</button>
      </div>`;
    const on = (k, f) => { const el = D.querySelector(k); if (el) el.onclick = f; };
    on('[data-labels]', () => editLabels(s));
    on('[data-fix]', () => startTap(s.mode, s));
    on('[data-sweepers]', () => runSweepers(s));
    on('[data-export]', () => exportThrow(s));
    on('[data-shotmore]', async () => {
      const r = await actions(`Lanzamiento ${n}`, [{ id: 'go', label: 'Ir al principio', icon: 'step-back' }, { id: 'del', label: 'Borrar este lanzamiento', icon: 'trash-2', danger: true }]);
      if (r === 'go') { player.pause(); player.seek(s.t0 + 0.001); }
      if (r === 'del' && await confirmSheet('¿Borrar este lanzamiento?', 'Se borran su seguimiento y sus datos. El vídeo no se toca.', { ok: 'Borrar', danger: true })) {
        await shotsDb.remove(s.id); list = list.filter(x => x.id !== s.id); sel = null; paintShots(); paintDetail(); updView(); player.redraw(); toast('Lanzamiento borrado');
      }
    });
    if (S.profile) { topView(D.querySelector('[data-top]'), s, S); chartSpeed(D.querySelector('[data-spchart]'), s, S); }
    if (!isSw && rot?.seen) {
      const t0 = s.times[0], t1 = s.times[s.times.length - 1], mx = Math.max(0.03, ...s.tape.filter(x => x != null));
      axisChart(D.querySelector('[data-rotchart]'), t0, t1, [{ name: tpName, color: TP.css, pts: s.times.map((t, i) => [t, s.tape[i] == null ? null : s.tape[i] / mx * 100]) }], 100, ' %', `Presencia de la ${tpName}: ${rot.seen} apariciones`, [S.farHog?.t, S.nearHog?.t]);
    }
    if (isSw) {
      const t0 = s.times[0], t1 = s.times[s.times.length - 1];
      axisChart(D.querySelector('[data-swchart]'), t0, t1, [
        { name: 'Barredor izquierdo', color: '#5b9dff', dots: true, pts: (sw.izq?.windows || []).map(x => [x.t, x.f]) },
        { name: 'Barredor derecho', color: '#FFD618', dots: true, pts: (sw.der?.windows || []).map(x => [x.t, x.f]) }
      ], 8, '/s', 'Frecuencia de barrido de cada barredor', [S.farHog?.t, S.nearHog?.t]);
    }
    live();
  }
  function axisChart(el, t0, t1, series, yMax, unit, label, marks = []) {
    const X = t => ((t - t0) / (t1 - t0 || 1)) * 100, Y = v => 100 - v / yMax * 100;
    const body = series.map(sr => sr.dots
      ? sr.pts.map(([t, y]) => `<circle cx="${X(t).toFixed(2)}" cy="${Y(y).toFixed(2)}" r="1.6" fill="${sr.color}" vector-effect="non-scaling-stroke"/>`).join('')
      : `<path d="${sr.pts.map(([t, y], k) => (y == null ? '' : `${k && sr.pts[k - 1][1] != null ? 'L' : 'M'}${X(t).toFixed(2)} ${Y(y).toFixed(2)}`)).join(' ')}" fill="none" stroke="${sr.color}" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join('');
    const hogs = marks.filter(x => x != null).map(t => `<line x1="${X(t)}" x2="${X(t)}" y1="0" y2="100" stroke="#ff6b5e" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>`).join('');
    el.innerHTML = `<div class="ai__axis t-xs num"><span>${yMax}${unit}</span><span>0</span></div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="ai__svg" aria-hidden="true">${hogs}${body}<line data-ph x1="0" x2="0" y1="0" y2="100" class="ai__ph" vector-effect="non-scaling-stroke"/></svg>
      <div class="mt-legend t-xs">${series.map(sr => `<span><i style="background:${sr.color}"></i>${esc(sr.name)}</span>`).join('')}${hogs ? '<span><i style="background:#ff6b5e"></i>Líneas de hog</span>' : ''}</div>`;
    el.setAttribute('aria-label', label + '. Toca para ir a ese momento.');
    el.dataset.t0 = t0; el.dataset.t1 = t1;
    const svg = el.querySelector('svg');
    svg.onpointerdown = e => { const b = svg.getBoundingClientRect(); player.pause(); player.seek((t0 + (e.clientX - b.left) / b.width * (t1 - t0)) / 1000); };
  }
  function chartSpeed(el, s, S) {
    const { speed } = throwTrack(s, CAL), t0 = s.times[0], t1 = s.times[s.times.length - 1];
    const top = Math.max(1, Math.ceil(Math.max(...speed.filter(x => x != null)) * 2) / 2);
    axisChart(el, t0, t1, [{ name: 'Fuerza (m/s)', color: '#ff9f43', pts: s.times.map((t, i) => [t, speed[i]]) }], top, ' m/s', 'Fuerza (velocidad) de la piedra en el tiempo', [S.farHog?.t, S.nearHog?.t]);
  }
  // Pista entera vista desde arriba con la misma orientación que la cámara: la casa de la cámara abajo,
  // quien lanza arriba, y la izquierda y la derecha como en el vídeo. Al lado, la distancia a la línea central ampliada.
  function topView(el, s, S) {
    const P = S.profile, y0 = PISTA.BACK_NEAR - 0.4, y1 = PISTA.HACK_FAR + 0.3;
    const H = 460, k = H / (y1 - y0), Yp = Y => (y1 - Y) * k;
    const sw = 2 * PISTA.HALF_W * k, X1 = cm => sw / 2 + (cm / 100) * k;
    const maxLat = Math.max(30, ...P.map(p => Math.abs(p[1]))), A = 112, X2 = cm => sw + 26 + A / 2 + cm / maxLat * (A / 2 - 4);
    const house = Yc => [...RINGS].reverse().map((R, j) => `<circle cx="${sw / 2}" cy="${Yp(Yc)}" r="${R * k}" fill="${['#1f6feb', '#ffffff', '#c62828', '#ffffff'][j]}"/>`).join('');
    const path1 = P.map((p, j) => `${j ? 'L' : 'M'}${X1(p[1]).toFixed(1)} ${Yp(p[0]).toFixed(1)}`).join(' ');
    const path2 = P.map((p, j) => `${j ? 'L' : 'M'}${X2(p[1]).toFixed(1)} ${Yp(p[0]).toFixed(1)}`).join(' ');
    const hl = Y => `<line x1="0" x2="${sw}" y1="${Yp(Y)}" y2="${Yp(Y)}" stroke="#c62828" stroke-width="1.2"/><line x1="${sw + 26}" x2="${sw + 26 + A}" y1="${Yp(Y)}" y2="${Yp(Y)}" stroke="#c62828" stroke-width=".8" stroke-dasharray="3 2"/>`;
    const thin = Y => `<line x1="0" x2="${sw}" y1="${Yp(Y)}" y2="${Yp(Y)}" stroke="#1b2430" stroke-width=".5"/>`;
    const fin = S.stop || null, W = sw + 26 + A + 4, lab = (Y, t) => `<text x="${sw + 26 + A / 2}" y="${Yp(Y) - 3}" font-size="8" fill="#8d99a8" text-anchor="middle">${t}</text>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H + 16}" style="width:100%;max-width:${Math.round(W * 1.5)}px;height:auto" aria-hidden="true">
      <rect x="0" y="0" width="${sw}" height="${H}" fill="#e9eef3"/>
      ${house(0)}${house(PISTA.TEE_FAR)}
      <line x1="${sw / 2}" x2="${sw / 2}" y1="0" y2="${H}" stroke="#1b2430" stroke-width=".5"/>
      ${thin(0)}${thin(PISTA.TEE_FAR)}${thin(PISTA.BACK_NEAR)}${thin(PISTA.BACK_FAR)}
      ${hl(PISTA.HOG_NEAR)}${hl(PISTA.HOG_FAR)}
      <rect x="${sw / 2 - 4}" y="${Yp(PISTA.HACK_FAR) - 2}" width="8" height="4" fill="#1b2430"/>
      <path d="${path1}" fill="none" stroke="#0f141a" stroke-width="1.3" stroke-linejoin="round"/>
      ${fin ? `<circle cx="${X1(fin.lat)}" cy="${Yp(fin.Y)}" r="${STONE_R * k}" fill="#FFD618" stroke="#0f141a" stroke-width=".6"/>` : ''}
      <rect x="${sw + 26}" y="0" width="${A}" height="${H}" fill="rgba(127,140,160,.10)" rx="4"/>
      <line x1="${X2(0)}" x2="${X2(0)}" y1="0" y2="${H}" stroke="#8d99a8" stroke-width=".8"/>
      ${lab(PISTA.HOG_FAR, 'hog de salida')}${lab(PISTA.HOG_NEAR, 'hog de llegada')}
      <path d="${path2}" fill="none" stroke="#FFD618" stroke-width="2" stroke-linejoin="round"/>
      <text x="${sw / 2}" y="${H + 12}" font-size="9" fill="#8d99a8" text-anchor="middle">cámara</text>
      <text x="${X2(0)}" y="${H + 12}" font-size="9" fill="#8d99a8" text-anchor="middle">central</text>
      <text x="${sw + 28}" y="${H + 12}" font-size="9" fill="#8d99a8">−${Math.round(maxLat)}</text>
      <text x="${sw + 24 + A}" y="${H + 12}" font-size="9" fill="#8d99a8" text-anchor="end">+${Math.round(maxLat)} cm</text>
    </svg><p class="t-xs t-muted" style="margin:4px 0 0">Como la ve la cámara: su casa abajo, quien lanza arriba, y la izquierda y la derecha como en el vídeo. A la izquierda, la pista a escala; a la derecha, la distancia a la línea central ampliada (− izquierda, + derecha).</p>`;
    el.setAttribute('aria-label', `Trayectoria vista con la orientación de la cámara: ${S.release ? 'sale ' + toBtn(S.release.lat) : ''}${S.stop ? ', se para ' + toBtn(S.stop.lat) + ' a ' + Math.round(S.stop.dist * 100) + ' cm del botón' : ''}`);
  }
  function live() {
    const ms = player.currentTime * 1000;
    q('[data-detail]')?.querySelectorAll('.mt-chart').forEach(el => {
      const ph = el.querySelector('[data-ph]'); if (!ph) return;
      const x = (ms - el.dataset.t0) / (el.dataset.t1 - el.dataset.t0 || 1) * 100;
      ph.setAttribute('x1', x); ph.setAttribute('x2', x); ph.style.display = x < 0 || x > 100 ? 'none' : '';
    });
  }

  async function editLabels(s) {
    const lb = s.labels || {}, none = [{ value: '', label: '—' }], ath = await athletes.list(), S = sumOf(s);
    const r = await fieldSheet('Datos del lanzamiento', [
      { name: 'deportista', label: 'Deportista que lanza', type: 'select', value: lb.deportista || '', options: [...none, ...ath.map(a => ({ value: a.name, label: a.name }))], hint: ath.length ? '' : 'Añade deportistas en Biomecánica para elegirlos aquí.' },
      { name: 'tipo', label: 'Tipo de tiro', type: 'select', value: lb.tipo || '', options: [...none, ...SHOT_TYPES.map(t => ({ value: t, label: t }))] },
      { name: 'rot', label: 'Rotación', type: 'select', value: lb.rot || S.rotGuess || '', options: [...none, ...ROTATIONS.map(t => ({ value: t, label: t }))], hint: S.rotGuess && !lb.rot ? 'Propuesta según la curva de la piedra. Cámbiala si no es correcta.' : '' },
      { name: 'notas', label: 'Notas', value: lb.notas || '' }
    ]);
    if (!r) return;
    for (const k in r) if (typeof r[k] === 'string') r[k] = r[k].trim();
    const saved = await shotsDb.save({ ...s, labels: { ...lb, ...r } });
    list = list.map(x => (x.id === s.id ? saved : x));
    paintShots(); paintDetail(); toast('Datos guardados', { type: 'success' });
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
  function stopInteraction() { if (!interaction) return; capture(false); interaction = null; calibPts = []; tap = null; hint(null); updView(); player.redraw(); }
  async function newThrow() {
    if (!CAL) { toast('Calibra antes la pista.', { type: 'error' }); return; }
    const r = await actions('¿Cómo es este lanzamiento?', [
      { id: 'piedra', label: `Sin barredores · vueltas con la ${tapeOf(m.tape).name}`, icon: 'circle' },
      { id: 'barrido', label: 'Con barredores · frecuencia y escobas', icon: 'person-standing' }
    ]);
    if (r) startTap(r, null);
  }
  function startTap(mode, s) {
    stopInteraction(); player.pause(); pendingMode = mode; fixShot = s; interaction = 'seed'; capture(true); updView(); player.redraw();
    hint(s ? 'Corregir piedra: en este fotograma, mantén el dedo sobre el centro del granito (no el asa), ajusta con la lupa y suelta. La app vuelve a seguirla desde aquí.'
      : 'Nuevo lanzamiento: en el momento de soltar la piedra, mantén el dedo sobre el centro del granito (no el asa), ajusta con la lupa y suelta.', stopInteraction);
  }
  function startCalib() {
    stopInteraction(); player.pause(); interaction = 'calib'; calibPts = []; capture(true); updView(); player.redraw(); calibHint();
  }
  function calibHint() {
    hint(`Calibrar pista (${calibPts.length + 1} de ${CALIB6.length}): mantén el dedo sobre ${CALIB6[calibPts.length].label}. Ajusta con la lupa y suelta.`, stopInteraction,
      calibPts.length ? '<button class="btn btn--sm btn--secondary" data-undo>Deshacer punto</button>' : '');
    const u = q('[data-hint] [data-undo]'); if (u) u.onclick = () => { calibPts.pop(); calibHint(); player.redraw(); };
  }
  function onDown(e) { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (er) { /* puntero ya suelto */ } const [x, y] = toNorm(e); tap = { x, y }; player.redraw(); }
  function onMove(e) { if (!tap) return; const [x, y] = toNorm(e); tap = { x, y }; player.redraw(); }
  async function onUp() {
    if (!tap) return;
    const p = tap; tap = null;
    if (interaction === 'seed') {
      capture(false); interaction = null; hint(null);
      runThrow({ t: player.currentTime, x: p.x, y: p.y }, pendingMode, fixShot);
      return;
    }
    if (interaction === 'calib') {
      calibPts.push([p.x, p.y]); player.redraw();
      if (calibPts.length < CALIB6.length) { calibHint(); return; }
      const pts = calibPts.slice(), aspect = player.vw / player.vh, c = makeCalib6(pts, aspect);
      capture(false); interaction = null; calibPts = []; hint(null);
      if (!c) { toast('Esos puntos no encajan con una pista de curling. Repite la calibración tocando cada punto con la lupa.', { type: 'error', ms: 7000 }); paintPanel(); return; }
      m = await matches.save({ ...m, calib6: { pts, aspect } }); CAL = mkCal(); cache.clear(); showLines = true;
      paintPanel(); paintShots(); paintDetail(); updView(); player.redraw();
      toast(c.err > 0.15 ? 'Pista calibrada, pero algún punto no encaja del todo. Comprueba las líneas azules y rojas y, si no coinciden, repite.' : 'Pista calibrada. Comprueba que las líneas azules coinciden con las casas y las rojas con las hog.', { type: c.err > 0.15 ? 'info' : 'success', ms: 7000 });
    }
  }
  function onCancel() { tap = null; player.redraw(); }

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
      if (e.name === 'AbortError') toast('Análisis cancelado'); else { console.warn(e); toast('No he podido terminar el análisis de este lanzamiento.', { type: 'error' }); }
    }
  }
  const runThrow = (seed, mode, fix) => longTask(fix ? 'Volviendo a seguir la piedra' : 'Analizando el lanzamiento', async (signal, onProgress) => {
    const res = await analyzeThrow(blob, seed, CAL, { fps: player.fps, mode, signal, onProgress, stopRef, tape: m.tape || 'amarillo' });
    let rec;
    if (fix) {
      const cut = Math.round(seed.t * 1000), keep = fix.times.map((t, i) => (t < cut - 5 ? i : -1)).filter(i => i >= 0);
      const pick = (a, b) => [...keep.map(i => (a ? a[i] : null)), ...b];
      rec = await shotsDb.save({ ...fix, times: pick(fix.times, res.times), pts: pick(fix.pts, res.pts), ...(res.tape ? { tape: pick(fix.tape, res.tape) } : {}), sweep: { izq: pick(fix.sweep?.izq, res.sweep.izq), der: pick(fix.sweep?.der, res.sweep.der) }, brooms: { izq: pick(fix.brooms?.izq, res.brooms.izq), der: pick(fix.brooms?.der, res.brooms.der) }, sweepers: null, end: res.end, tapeColor: res.tapeColor });
      list = list.map(x => (x.id === fix.id ? rec : x));
    } else {
      rec = await shotsDb.save({ match_id: id, video_id: curVid, seed, ...res, labels: {} });
      list = [...list, rec]; order();
    }
    cache.clear();
    select(rec.id, false);
    const S = sumOf(rec), n = list.indexOf(rec) + 1;
    const parts = chipsOf(S);
    return { text: `Lanzamiento ${n} analizado (fin: ${res.end})${parts.length ? ': ' + parts.join(', ') : ''}.` };
  }, { canFinish: true });
  const runSweepers = s => longTask('Analizando los barredores', async (signal, onProgress) => {
    const swr = await analyzeSweepers(blob, s, { signal, onProgress });
    const saved = await shotsDb.save({ ...s, sweepers: swr });
    list = list.map(x => (x.id === s.id ? saved : x)); paintDetail();
    const SS = sweeperSummary(swr), found = SS.izq.n + SS.der.n;
    return found ? { text: 'Barredores analizados: inclinación del tronco y ángulo del palo en la ficha' } : { text: 'No he encontrado a los barredores junto a la piedra en este lanzamiento', type: 'info' };
  });

  // ---------- Exportar ----------
  function liveLines(s, S, t) {
    const ms = t * 1000, out = [], { Gs, speed } = throwTrack(s, CAL);
    let i = -1; s.times.forEach((x, k) => { if (x <= ms + 20) i = k; });
    if (S.hogHog) out.push(ms < S.farHog.t ? 'Hog a hog: esperando la hog' : ms < S.nearHog.t ? `Hog a hog: ${fmt((ms - S.farHog.t) / 1000, 1)} s…` : `Hog a hog: ${fmt(S.hogHog.dt)} s · ${fmt(S.hogHog.v)} m/s`);
    if (i >= 0 && speed[i] != null) out.push(`Fuerza: ${fmt(speed[i])} m/s`);
    if (i >= 0 && Gs[i]) out.push(`Línea central: ${toBtn(latOf(Gs[i][0]) * 100)}`);
    if (s.mode !== 'barrido' && S.rot?.rps && S.farHog) {
      const ref = S.farHog.t, R = S.rot, ph = tt => { const a = R.times; if (tt <= a[0]) return (tt - a[0]) / 1000 * R.rps; for (let k = 0; k < a.length - 1; k++) if (tt <= a[k + 1]) return k + (tt - a[k]) / (a[k + 1] - a[k]); return a.length - 1 + (tt - a[a.length - 1]) / 1000 * R.rps; };
      if (ms >= ref) out.push(`Vueltas desde la hog: ${fmt(Math.max(0, ph(Math.min(ms, S.stop?.t ?? ms)) - ph(ref)), 1)}`);
    }
    if (s.mode === 'barrido' && S.sweep) {
      const near = x => { if (!x) return null; let b = null; for (const w of x.windows) if (Math.abs(w.t - ms) <= 400) b = w.f; return b; };
      const a = near(S.sweep.izq), b = near(S.sweep.der);
      out.push(`Barrido (ciclos/s) · izq. ${a ? fmt(a, 1) : '—'} · der. ${b ? fmt(b, 1) : '—'}`);
    }
    if (S.stop && ms >= S.stop.t) out.push(`Parada: ${Math.round(S.stop.dist * 100)} cm del botón`);
    return out;
  }
  function drawPanel(c, o, s, S, t) {
    const W = o.out?.w || o.rect.w, fs = Math.max(13, Math.round(W * 0.022)), lines = liveLines(s, S, t);
    if (!lines.length) return;
    c.save(); c.font = `700 ${fs}px system-ui, sans-serif`; c.textBaseline = 'top';
    const w = Math.max(...lines.map(l => c.measureText(l).width)) + fs * 1.2;
    c.fillStyle = 'rgba(15,20,26,.75)'; c.fillRect(0, 0, w, lines.length * fs * 1.45 + fs * 0.6);
    lines.forEach((l, k) => { c.fillStyle = k === 0 ? '#FFD618' : '#fff'; c.fillText(l, fs * 0.6, fs * 0.45 + k * fs * 1.45); });
    c.restore();
  }
  async function exportThrow(s) {
    if (!exportSupported()) { toast('Este navegador no puede crear vídeos. Necesitas Safari de iOS 17 o posterior, o Chrome.', { type: 'error', ms: 7000 }); return; }
    const S = sumOf(s), ctrl = new AbortController(), n = list.indexOf(s) + 1;
    let setP, finish;
    sheet(`<div class="pad stack" data-box><h2 class="t-lg">Exportando el lanzamiento ${n}…</h2><div class="progress"><span data-bar style="width:0%"></span></div><span class="t-sm t-muted num" data-pct>0 %</span>
      <div class="sheet__buttons"><button class="btn btn--secondary" data-cancel>Cancelar</button></div></div>`, (el, close) => {
      el.querySelector('[data-cancel]').onclick = () => { ctrl.abort(); close('cancel'); };
      setP = p => { el.querySelector('[data-bar]').style.width = p * 100 + '%'; el.querySelector('[data-pct]').textContent = Math.round(p * 100) + ' %'; };
      finish = (html, bind) => { el.querySelector('[data-box]').innerHTML = html; bind?.(el, close); };
    }, { label: 'Exportar vídeo del lanzamiento' });
    try {
      const ov = (c, o, t) => { if (CAL && showLines) drawPista(c, o, CAL); drawThrow(c, o, s, t, { trail: showTrail }); drawPanel(c, o, s, S, t); };
      const res = await exportMp4({ blob, meta: v, anns: [], overlay: ov, view: follow ? (t => followView(s, t)) : null, start: Math.max(0, s.t0 - 1), end: s.times[s.times.length - 1] / 1000 + 1.5, rate: 1, onProgress: p => setP?.(p), signal: ctrl.signal });
      const name = `${(m.title || 'sesion').replace(/[^\w\-áéíóúñü ]/gi, '').trim().replace(/\s+/g, '_')}_lanzamiento${n}.mp4`;
      finish(`<h2 class="t-lg">Vídeo del lanzamiento listo</h2><div class="sheet__buttons"><button class="btn btn--secondary" data-close>Cerrar</button><button class="btn btn--primary" data-share>${icon('share-2')}Compartir</button></div>`, (el, close) => {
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
    const f = (x, d = 2) => (x == null || !isFinite(x) ? '' : fmt(x, d));
    const r0 = x => (x == null || !isFinite(x) ? '' : Math.round(x));
    const head = ['Lanzamiento', 'Vídeo', 'Inicio (s)', 'Modo', 'Deportista', 'Tipo', 'Rotación', 'Giro según la curva',
      'Al soltar: distancia a la central (cm, + derecha de la cámara)', 'Al soltar: metros antes de la hog', 'Hog a hog (s)', 'Fuerza media hog-hog (m/s)',
      'Fuerza en la hog de salida (m/s)', 'Central en la hog de salida (cm)', 'Fuerza en la hog de llegada (m/s)', 'Central en la hog de llegada (cm)',
      'Distancia al botón (cm)', 'Dentro de la casa', 'Central al pararse (cm)', 'Hog a parada (s)', 'Curva (cm, + hacia la derecha de la cámara)',
      'Vueltas hog a hog', 'Vueltas hog a parada', 'Vueltas por segundo',
      'Barrido izq.: ciclos/s', 'Barrido izq.: barridos', 'Barrido izq.: segundos', 'Barrido der.: ciclos/s', 'Barrido der.: barridos', 'Barrido der.: segundos', 'Barridos en total',
      'Fin del seguimiento', 'Notas'];
    const rows = list.map((s, i) => {
      const S = sumOf(s), lb = s.labels || {}, R = S.rot || {}, W = S.sweep || {};
      return [i + 1, VIDS.indexOf(vidOf(s)) + 1, fmt(s.t0, 2), MODES[s.mode] || '', lb.deportista, lb.tipo, lb.rot, S.rotGuess || '',
        r0(S.release?.lat), S.release ? f(mFromHog(S.release.Y), 1) : '', f(S.hogHog?.dt), f(S.hogHog?.v),
        f(S.farHog?.v), r0(S.farHog?.lat), f(S.nearHog?.v), r0(S.nearHog?.lat),
        S.stop ? Math.round(S.stop.dist * 100) : '', S.stop ? (S.stop.inHouse ? 'Sí' : 'No') : '', r0(S.stop?.lat), f(S.hogStop, 1), r0(S.curl),
        f(R.hogHog, 1), f(R.hogStop, 1), f(R.rps, 2),
        f(W.izq?.mean, 1), W.izq?.strokes ?? '', f(W.izq?.secs, 1), f(W.der?.mean, 1), W.der?.strokes ?? '', f(W.der?.secs, 1), S.strokes ?? '',
        S.end, lb.notas].map(cell).join(';');
    });
    const meta = [`Sesión;${cell(m.title)}`, `Lugar;${cell(m.place || '')}`, `Calle;${cell(m.calle || '')}`, `Fecha;${cell(m.date || '')}`, 'Cámara;En el hack contrario, sobre la línea central', `Vídeos;${VIDS.length}`, 'Izquierda y derecha;Como se ven en la cámara', ''];
    const csv = '﻿' + [cell(CREDIT_CSV), 'Lab Curling · Piedra y barrido', ...meta, head.map(cell).join(';'), ...rows].join('\r\n');
    const name = `${(m.title || 'sesion').replace(/[^\w\-áéíóúñü ]/gi, '').trim().replace(/\s+/g, '_')}_lanzamientos.csv`;
    const r = await shareFile(new Blob([csv], { type: 'text/csv' }), name);
    if (r === 'downloaded') toast('Tabla descargada (se abre con Excel)', { type: 'success' });
  }

  async function addVideos() {
    const files = await pickFiles({ multiple: true });
    if (!files?.length) return;
    const ids = await importVideos(files, m.title);
    if (!ids.length) return;
    m = await matches.save({ ...m, video_ids: [...VIDS, ...ids] });
    toast(ids.length === 1 ? 'Vídeo añadido con la misma calibración' : `${ids.length} vídeos añadidos con la misma calibración`, { type: 'success' });
    go(ids[0], null);
  }
  async function removeVideo() {
    const n = list.filter(s => vidOf(s) === curVid).length;
    if (!await confirmSheet(`¿Quitar el vídeo ${vidN}?`, `Se borran el vídeo${n ? ` y ${n === 1 ? 'su lanzamiento' : 'sus ' + n + ' lanzamientos'}` : ''}. La calibración y los demás vídeos no se tocan.`, { ok: 'Quitar', danger: true })) return;
    for (const s of list.filter(x => vidOf(x) === curVid)) await shotsDb.remove(s.id);
    const rest = VIDS.filter(x => x !== curVid);
    m = await matches.save({ ...m, video_id: rest[0], video_ids: rest });
    await videos.purge?.(curVid);
    toast('Vídeo quitado'); go(rest[0], null);
  }

  // ---------- Opciones ----------
  q('[data-more]').onclick = async () => {
    const r = await actions('Opciones de la sesión', [
      { id: 'edit', label: 'Datos de la sesión', icon: 'tag' },
      { id: 'calib', label: CAL ? 'Calibrar la pista de nuevo' : 'Calibrar la pista', icon: 'ruler' },
      { id: 'add', label: 'Añadir vídeos de lanzamientos', icon: 'plus' },
      ...(liveSupported() ? [{ id: 'live', label: 'Grabar en directo', icon: 'video' }] : []),
      ...(VIDS.length > 1 ? [{ id: 'rmv', label: `Quitar el vídeo ${vidN}`, icon: 'trash-2', danger: true }] : []),
      { id: 'csv', label: 'Exportar tabla de lanzamientos', icon: 'download' },
      { id: 'del', label: 'Borrar la sesión', icon: 'trash-2', danger: true }
    ]);
    if (r === 'edit') {
      const d = await sessionForm(m); if (!d) return;
      const tapeChanged = (d.tape || 'amarillo') !== (m.tape || 'amarillo');
      m = await matches.save({ ...m, title: d.title.trim(), place: d.place.trim(), calle: d.calle, date: d.date, tape: d.tape || 'amarillo' });
      root.querySelector('h1').textContent = m.title; toast(tapeChanged && list.some(x => x.mode === 'piedra') ? 'Datos guardados. El nuevo color de la tira se usa en los lanzamientos que analices a partir de ahora (o con «Corregir piedra»).' : 'Datos guardados', { type: 'success', ms: tapeChanged ? 6000 : 3000 });
    }
    if (r === 'calib') startCalib();
    if (r === 'add') addVideos();
    if (r === 'live') goLive();
    if (r === 'rmv') removeVideo();
    if (r === 'csv') exportCsv();
    if (r === 'del' && await confirmSheet('¿Borrar la sesión?', `Se borran ${VIDS.length === 1 ? 'el vídeo' : 'los ' + VIDS.length + ' vídeos'} y ${list.length === 1 ? '1 lanzamiento' : list.length + ' lanzamientos'}. No se puede deshacer.`, { ok: 'Borrar', danger: true })) {
      await matches.remove(id); toast('Sesión borrada'); location.hash = '#/piedra';
    }
  };

  paintPanel(); paintShots(); paintDetail();
  // aviso de formato (vertical o bandas negras): con el primer fotograma ya decodificado
  (async () => {
    try {
      if (player.video.readyState < 2) await new Promise(r => { player.video.addEventListener('loadeddata', r, { once: true }); setTimeout(r, 3000); });
      fmtIssue = formatIssue(player.video); if (fmtIssue && !running) paintPanel();
    } catch (e) { /* sin aviso */ }
  })();
  if (wantSel && list.some(x => x.id === wantSel)) select(wantSel, true);
  if (!CAL) setTimeout(() => { if (!CAL && !interaction) toast('Empieza calibrando la pista: pulsa «Calibrar pista».', { ms: 5000 }); }, 600);
  return () => {
    running?.abort(); stopInteraction(); offT(); controls.destroy();
    player.overlays = player.overlays.filter(f => f !== overlay); player.destroy();
  };
}
