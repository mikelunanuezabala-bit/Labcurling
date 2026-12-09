// Panel «Análisis con IA» del visor: esqueleto automático, ángulos, piedra, gráfica, marcas automáticas,
// corrección de puntos y ángulo guiado.
import { poses, stones } from './db.js';
import { MODES, METRICS, analyzeVideo, indexAt, pointsAt, measure, series, stats, fmtMetric, describe, drawPose, KEY_POINTS, POINT_NAMES, VIS_OK } from './pose.js';
import { trackStone, stoneIndexAt, stoneAt, stoneStats, stoneSpeeds, stoneDeviation, stoneForward, detectDrive, detectRelease, drawStone, STONE_CM, STONE_KH } from './stone.js';
import { esc, toast, actions, confirmSheet } from './ui.js';
import { icon } from './icons.js';

const pref = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

// Ángulos que se pueden marcar a mano tocando los puntos en orden.
export const GUIDED = [
  { id: 'knee', label: 'Rodilla', steps: ['la cadera', 'la rodilla', 'el tobillo'] },
  { id: 'hip', label: 'Cadera', steps: ['el hombro', 'la cadera', 'la rodilla'] },
  { id: 'elbow', label: 'Codo', steps: ['el hombro', 'el codo', 'la muñeca'] },
  { id: 'trunk', label: 'Tronco respecto al hielo', steps: ['la cadera', 'el hombro'], degree: true }
];

// Medidas de la piedra. needsPose: necesita también el esqueleto.
const STONE_METRICS = {
  lado: [
    { key: 'stone_speed', label: 'Velocidad de la piedra', unit: 'm/s', color: '#ff9f43' },
    { key: 'hand_stone', label: 'Distancia mano–piedra', unit: 'cm', color: '#c56cf0', needsPose: true }
  ],
  frente: [
    { key: 'stone_off', label: 'Piedra respecto a la cadera', unit: '%', color: '#ff6b5e', needsPose: true },
    { key: 'stone_dev', label: 'Desvío de la trayectoria', unit: 'cm', color: '#ff9f43' }
  ]
};
const fmtAny = (m, v) => {
  if (v == null) return '—';
  if (m.unit === 'm/s') return v.toFixed(2).replace('.', ',') + ' m/s';
  if (m.unit === 'cm') return `${m.key === 'stone_dev' && v > 0.5 ? '+' : ''}${Math.round(v)} cm`;
  if (m.key === 'stone_off') return `${v > 0 ? '+' : ''}${Math.round(v)} %`;
  return fmtMetric(m, v);
};
const describeAny = (m, v) => {
  if (v == null) return '';
  if (m.key === 'stone_speed') return 'medida con el diámetro de la piedra';
  if (m.key === 'hand_stone') return 'del centro de la piedra a la muñeca';
  if (m.key === 'stone_dev') return Math.abs(v) < 3 ? 'recta' : 'respecto a la recta de principio a fin';
  if (m.key === 'stone_off') return Math.abs(v) < 5 ? 'centrada con la cadera' : (v > 0 ? 'hacia la derecha de la imagen' : 'hacia la izquierda de la imagen');
  return describe(m, v);
};
const smooth = a => a.map((v, i) => { if (v == null) return null; let s = 0, c = 0; for (let j = i - 2; j <= i + 2; j++) if (a[j] != null) { s += a[j]; c++; } return s / c; });

/**
 * host: contenedor del panel. ctx: { videoId, player, blob, meta, stopDrawing(), addAnnotation(a), hint(text|null, onCancel), setMarker(phase, ms) }
 */
export function mountAi(host, ctx) {
  const { videoId, player } = ctx;
  let rec = null, ser = null, dir = 1, st = null;           // esqueleto
  let tr = null, trSt = null, trSpeed = null, trDev = null;  // piedra
  let show = pref('ai-show', true), showStone = pref('ai-show-stone', true), sel = pref('ai-metric', null);
  let running = null;          // AbortController de un análisis o seguimiento en curso
  let mode = pref('ai-mode', 'lado');
  let interaction = null;      // 'fix' | 'guided' | 'seed' | 'stonefix' | null
  let drag = null;             // corrección de un punto del cuerpo: { idx, frame, xy }
  let guided = null;           // { def, pts: [] }
  let seedDraft = null;        // piedra que se está marcando: { x, y, r }

  const viewMode = () => rec?.mode || tr?.mode || mode;

  const overlay = (c, o, t) => {
    if (rec && (show || interaction === 'fix')) {
      const i = indexAt(rec, t);
      let p = pointsAt(rec, i);
      if (p && drag && drag.frame === i) { p = p.slice(); p[drag.idx] = [drag.xy[0], drag.xy[1], 1, true]; }
      drawPose(c, o, p, rec.mode, dir, { sel: drag?.idx ?? -1, editing: interaction === 'fix' });
    }
    if (tr && (showStone || interaction === 'stonefix')) drawStone(c, o, tr, stoneIndexAt(tr, t), { editing: interaction === 'stonefix' });
    if (seedDraft) {
      const r = o.rect, q = [r.x + seedDraft.x * r.w, r.y + seedDraft.y * r.h], rx = seedDraft.r * r.w;
      c.save(); c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.setLineDash([6, 4]);
      c.beginPath(); c.ellipse(q[0], q[1], Math.max(4, rx), Math.max(3, rx * STONE_KH), 0, 0, Math.PI * 2); c.stroke(); c.restore();
    }
  };
  player.overlays.push(overlay);

  const recompute = () => {
    if (rec) { ser = series(rec); dir = ser.dir; st = stats(rec); }
    if (tr) { trSt = stoneStats(tr); trSpeed = smooth(stoneSpeeds(tr)); trDev = smooth(stoneDeviation(tr)); }
  };

  // Medidas visibles ahora mismo
  function metricList() {
    const vm = viewMode(), list = [];
    if (rec) list.push(...METRICS[vm].filter(m => !(tr && m.key === 'hand_off')));
    if (tr) list.push(...STONE_METRICS[vm].filter(m => !m.needsPose || rec));
    return list;
  }
  // Valor de una medida de piedra que combina piedra y esqueleto, en un tiempo dado (ms)
  function combo(key, tMs) {
    const si = stoneIndexAt(tr, tMs / 1000), s = stoneAt(tr, si);
    if (!s || !rec) return null;
    const p = pointsAt(rec, indexAt(rec, tMs / 1000));
    if (!p) return null;
    const W = tr.w, H = tr.h, diam = 2 * s[2] * W;
    if (key === 'hand_stone') {
      const wr = p[15][1] > p[16][1] ? 15 : 16;
      if (p[wr][2] < VIS_OK) return null;
      return Math.hypot((p[wr][0] - s[0]) * W, (p[wr][1] - s[1]) * H) / diam * STONE_CM;
    }
    if (key === 'stone_off') {
      if (Math.min(p[11][2], p[12][2], p[23][2], p[24][2]) < VIS_OK) return null;
      const sw = Math.abs((p[11][0] - p[12][0]) * W) || 1, hipx = (p[23][0] + p[24][0]) / 2;
      return (s[0] - hipx) * W / sw * 100;
    }
    return null;
  }
  function valuesAt(t) {
    const out = { values: {}, dubious: {} };
    if (rec) Object.assign(out, measure(pointsAt(rec, indexAt(rec, t)), rec.mode, rec.w, rec.h, dir));
    if (tr) {
      const si = stoneIndexAt(tr, t);
      out.values.stone_speed = si >= 0 ? trSpeed[si] : null;
      out.values.stone_dev = si >= 0 ? trDev[si] : null;
      out.values.hand_stone = combo('hand_stone', t * 1000);
      out.values.stone_off = combo('stone_off', t * 1000);
    }
    return out;
  }
  function seriesOf(key) {
    if (rec && ser.data[key]) return { times: rec.times, data: ser.data[key] };
    if (!tr) return null;
    if (key === 'stone_speed') return { times: tr.times, data: trSpeed };
    if (key === 'stone_dev') return { times: tr.times, data: trDev };
    return { times: tr.times, data: smooth(tr.times.map(tm => combo(key, tm))) };
  }

  // ---------- Pintado ----------
  function paint() {
    if (running) return;
    const vm = viewMode(), ms = metricList();
    if (ms.length && (!sel || !ms.find(m => m.key === sel))) sel = ms[0].key;
    const fixing = interaction === 'fix', sfix = interaction === 'stonefix';
    const parts = [];
    parts.push(`<div class="ai__head"><h2 class="t-sm ai__title">${icon('sparkles')}Análisis con IA${rec || tr ? ` <span class="ai__badge">${MODES[vm].label}</span>` : ''}</h2>
      ${rec || tr ? `<button class="ibtn" data-aimore aria-label="Opciones del análisis">${icon('ellipsis-vertical')}</button>` : ''}</div>`);
    if (!rec) {
      parts.push(`<p class="t-xs t-muted ai__lead">La app encuentra sola el cuerpo y la piedra, y calcula ángulos, velocidad y alineación. Se hace en tu móvil: el vídeo no sale de aquí.</p>
        <div class="ai__modes" role="radiogroup" aria-label="Cómo está grabado el vídeo">
          ${Object.entries(MODES).map(([k, m]) => `<button class="ai__mode" role="radio" aria-checked="${k === vm}" data-mode="${k}"><b>${m.label}</b><span class="t-xs t-muted">${m.desc}</span></button>`).join('')}
        </div>
        <div class="ai__row"><button class="btn btn--primary" data-run>${icon('sparkles')}Analizar con IA</button>
        <button class="btn btn--secondary" data-guided>${icon('drafting-compass')}Ángulo guiado</button></div>`);
    } else {
      parts.push(`<div class="ai__row">
        <button class="btn btn--sm ai__toggle ${show ? 'is-active' : ''}" data-show aria-pressed="${show}">${icon('person-standing')}Esqueleto</button>
        <button class="btn btn--sm ${fixing ? 'is-active' : ''}" data-fix aria-pressed="${fixing}">${icon('move')}${fixing ? 'Terminar corrección' : 'Corregir puntos'}</button>
        <button class="btn btn--sm" data-guided>${icon('drafting-compass')}Ángulo guiado</button></div>
        <p class="t-xs ai__status ${st.pct < 60 ? 'is-warn' : ''}" data-st>${st.pct < 60 ? icon('triangle-alert') : ''}Cuerpo encontrado en el ${st.pct} % de los fotogramas analizados.${st.pct < 60 ? ' Graba de lado, con la deportista entera en el encuadre y sin nadie delante.' : ''}</p>`);
    }
    // Piedra
    parts.push(`<div class="ai__sub"><h3 class="t-xs ai__subh">Piedra</h3>`);
    if (!tr) parts.push(`<div class="ai__row"><button class="btn btn--sm btn--secondary" data-seed>${icon('circle')}Seguir la piedra</button></div>`);
    else parts.push(`<div class="ai__row">
        <button class="btn btn--sm ${showStone ? 'is-active' : ''}" data-showstone aria-pressed="${showStone}">${icon('chart-line')}Trayectoria</button>
        <button class="btn btn--sm ${sfix ? 'is-active' : ''}" data-stonefix aria-pressed="${sfix}">${icon('move')}${sfix ? 'Terminar' : 'Corregir piedra'}</button></div>
        <p class="t-xs ai__status ${trSt.pct < 50 ? 'is-warn' : ''}" data-sst>${trSt.pct < 50 ? icon('triangle-alert') : ''}Piedra seguida en el ${trSt.pct} % de los fotogramas.${trSt.pct < 50 ? ' Si se pierde, colócala con «Corregir piedra» y la app sigue desde ahí.' : ''}</p>`);
    parts.push(`</div>`);
    if (rec || tr) parts.push(`<div class="ai__row"><button class="btn btn--sm btn--secondary" data-auto>${icon('flag')}Marcas H y L automáticas</button></div>`);
    if (ms.length) parts.push(`<p class="t-xs ai__frame" data-fr role="status"></p>
      <ul class="ai__metrics" role="list">
        ${ms.map(m => `<li><button class="ai__metric" data-m="${m.key}" aria-pressed="${m.key === sel}"><span class="ai__dot" style="background:${m.color}"></span><span class="ai__ml">${esc(m.label)}<small class="t-muted" data-d="${m.key}"></small></span><span class="ai__mv num" data-v="${m.key}">—</span></button></li>`).join('')}
      </ul>
      <div class="ai__chart" data-chart role="img"></div>
      <p class="t-xs t-muted ai__foot">Los puntos grises y los valores con «?» son dudosos: corrígelos o mide con «Ángulo guiado». En el hack (postura muy baja) la IA suele fallar.${tr && vm === 'frente' ? ' Si la cámara se mueve, el desvío de la piedra incluye ese movimiento.' : ''}</p>`);
    host.innerHTML = parts.join('');
    const on = (sel2, fn) => { const el = host.querySelector(sel2); if (el) el.onclick = fn; };
    host.querySelectorAll('[data-mode]').forEach(b => b.onclick = async () => {
      mode = b.dataset.mode; setPref('ai-mode', mode);
      if (tr) { tr = await stones.set({ ...tr, mode }); recompute(); }
      sel = null; paint(); player.redraw();
    });
    on('[data-run]', run);
    on('[data-guided]', startGuided);
    on('[data-show]', () => { show = !show; setPref('ai-show', show); paint(); player.redraw(); });
    on('[data-fix]', () => fixing ? stopInteraction() : startFix());
    on('[data-seed]', startSeed);
    on('[data-showstone]', () => { showStone = !showStone; setPref('ai-show-stone', showStone); paint(); player.redraw(); });
    on('[data-stonefix]', () => sfix ? stopInteraction() : startStoneFix());
    on('[data-auto]', autoMarks);
    on('[data-aimore]', more);
    host.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { sel = b.dataset.m; setPref('ai-metric', sel); paint(); });
    paintChart(); live();
  }

  // Valores del fotograma actual
  function live() {
    if (running || !host.querySelector('[data-v]')) return;
    const t = player.currentTime;
    const { values, dubious } = valuesAt(t);
    const fr = host.querySelector('[data-fr]');
    if (fr) {
      const noBody = rec && !pointsAt(rec, indexAt(rec, t)), noStone = tr && !stoneAt(tr, stoneIndexAt(tr, t));
      fr.textContent = interaction === 'fix' ? 'Arrastra un punto a su sitio. Se guarda solo para este fotograma.' :
        interaction === 'stonefix' ? 'Arrastra la piedra a su sitio: la app vuelve a seguirla desde este fotograma.' :
        noBody ? 'En este fotograma la IA no ha encontrado el cuerpo. Mide con «Ángulo guiado».' :
        noStone ? 'En este fotograma no se ve la piedra o se ha perdido.' : '';
    }
    for (const m of metricList()) {
      const el = host.querySelector(`[data-v="${m.key}"]`); if (!el) continue;
      const v = values[m.key];
      el.textContent = v == null ? '—' : (dubious[m.key] ? '? ' : '') + fmtAny(m, v);
      el.classList.toggle('is-dub', !!dubious[m.key]);
      const d = host.querySelector(`[data-d="${m.key}"]`); if (d) d.textContent = v == null ? '' : describeAny(m, v);
    }
    const ph = host.querySelector('[data-ph]');
    if (ph) { const x = (t / (player.duration || 1)) * 100; ph.setAttribute('x1', x); ph.setAttribute('x2', x); }
  }

  function paintChart() {
    const el = host.querySelector('[data-chart]'); if (!el) return;
    const m = metricList().find(x => x.key === sel), s = m && seriesOf(sel);
    if (!s) { el.innerHTML = ''; return; }
    const data = s.data, vals = data.filter(v => v != null);
    if (!vals.length) { el.innerHTML = `<p class="t-xs t-muted">Sin datos fiables para esta medida.</p>`; return; }
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const fine = m.unit === 'm/s', unitTxt = m.unit === '°' ? '°' : ' ' + m.unit;
    if (fine) { const pad = Math.max(0.1, (hi - lo) * 0.15); lo = Math.max(0, Math.floor((lo - pad) * 10) / 10); hi = Math.ceil((hi + pad) * 10) / 10; }
    else { const pad = Math.max(5, (hi - lo) * 0.15); lo = Math.floor((lo - pad) / 5) * 5; hi = Math.ceil((hi + pad) / 5) * 5; }
    if (m.unit === '°' && !m.key.endsWith('tilt')) { lo = Math.max(0, lo); hi = Math.min(180, hi); }
    const D = player.duration || 1, H = 100;
    const X = tm => (tm / 1000 / D) * 100, Y = v => H - (v - lo) / (hi - lo || 1) * H;
    let d = '', pen = false;
    data.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(s.times[i]).toFixed(2)} ${Y(v).toFixed(2)} `; pen = true; });
    const zero = lo < 0 && hi > 0 ? `<line x1="0" x2="100" y1="${Y(0)}" y2="${Y(0)}" class="ai__zero"/>` : '';
    const f = v => (fine ? v.toFixed(1).replace('.', ',') : Math.round(v)) + unitTxt;
    el.innerHTML = `
      <div class="ai__axis t-xs num"><span>${f(hi)}</span><span>${f(lo)}</span></div>
      <svg viewBox="0 0 100 ${H}" preserveAspectRatio="none" class="ai__svg" aria-hidden="true">
        ${zero}<path d="${d}" fill="none" stroke="${m.color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
        <line data-ph x1="0" x2="0" y1="0" y2="${H}" class="ai__ph" vector-effect="non-scaling-stroke"/>
      </svg>`;
    el.setAttribute('aria-label', `Gráfica de ${m.label} en el tiempo, entre ${f(lo)} y ${f(hi)}. Toca para ir a ese momento.`);
    const svg = el.querySelector('svg');
    const seekAt = e => { const b = svg.getBoundingClientRect(); const x = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)); player.pause(); player.seek(x * D); };
    let down = false;
    svg.onpointerdown = e => { down = true; try { svg.setPointerCapture(e.pointerId); } catch (er) { /* puntero ya suelto */ } seekAt(e); };
    svg.onpointermove = e => { if (down) seekAt(e); };
    svg.onpointerup = () => { down = false; };
    live();
  }

  // ---------- Tareas largas (análisis del cuerpo y seguimiento de la piedra) ----------
  async function longTask(title, note, job) {
    if (running) return;
    ctx.stopDrawing();
    running = new AbortController();
    host.innerHTML = `
      <div class="ai__head"><h2 class="t-sm ai__title">${icon('sparkles')}${esc(title)}</h2></div>
      <p class="t-xs" data-prog role="status">Preparando…</p>
      <div class="progress" role="progressbar" aria-label="Progreso del análisis" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-bar style="width:0%"></span></div>
      <div class="ai__row"><button class="btn btn--secondary btn--sm" data-cancel>Cancelar</button></div>
      <p class="t-xs t-muted">${esc(note)}</p>`;
    host.querySelector('[data-cancel]').onclick = () => running?.abort();
    const prog = host.querySelector('[data-prog]'), bar = host.querySelector('[data-bar]'), pb = host.querySelector('.progress');
    const onProgress = (p, s) => { if (s) prog.textContent = s; bar.style.width = Math.round(p * 100) + '%'; pb.setAttribute('aria-valuenow', Math.round(p * 100)); };
    try {
      const msg = await job(running.signal, onProgress);
      running = null; recompute(); paint(); player.redraw();
      if (msg) toast(msg.text, { type: msg.type || 'success', ms: 5000 });
    } catch (e) {
      const cancelled = e.name === 'AbortError';
      running = null; recompute(); paint(); player.redraw();
      if (!cancelled) { console.warn(e); toast(e.userMsg || 'No he podido terminar el análisis. Comprueba la conexión la primera vez (tiene que descargar el motor).', { type: 'error', ms: 7000 }); }
      else toast('Análisis cancelado');
    }
  }
  const run = () => longTask('Análisis con IA', 'Puedes seguir mirando el vídeo mientras tanto. Si sales de esta pantalla, se cancela.', async (signal, onProgress) => {
    const out = await analyzeVideo(ctx.blob, { fps: player.fps, signal, onProgress });
    rec = await poses.set({ video_id: videoId, mode: viewMode(), ...out, overrides: {} });
    const s = stats(rec);
    return s.pct >= 60 ? { text: `Análisis terminado: cuerpo encontrado en el ${s.pct} % de los fotogramas` } : { text: `Análisis terminado, pero solo encuentra el cuerpo en el ${s.pct} % de los fotogramas`, type: 'info' };
  });
  const track = (seed, opts = {}) => longTask('Siguiendo la piedra', 'Si sales de esta pantalla, se cancela.', async (signal, onProgress) => {
    const out = await trackStone(ctx.blob, seed, { fps: player.fps, signal, onProgress, ...opts });
    tr = await stones.set({ video_id: videoId, mode: viewMode(), ...out });
    const s = stoneStats(tr);
    return { text: opts.onlyForward ? 'Piedra recolocada: seguimiento repetido desde este fotograma' : `Piedra seguida en el ${s.pct} % de los fotogramas`, type: s.pct >= 50 ? 'success' : 'info' };
  });

  // ---------- Marcas H y L automáticas ----------
  async function autoMarks() {
    const vm = viewMode();
    let H = null, L = null;
    if (tr) {
      const sf = stoneForward(tr, vm);
      H = detectDrive(tr.times, tr.pts.map(p => (p ? (vm === 'frente' ? p[1] * tr.h : p[0] * tr.w) * sf / (2 * p[2] * tr.w) : null)));
    }
    if (H == null && rec) {
      const pts = rec.lm.map((_, i) => pointsAt(rec, i));
      const fw = pts.map(p => { if (!p || Math.min(p[23][2], p[24][2]) < VIS_OK) return null; return vm === 'frente' ? (p[23][1] + p[24][1]) / 2 * rec.h : (p[23][0] + p[24][0]) / 2 * rec.w * dir; });
      H = detectDrive(rec.times, fw);
    }
    if (tr && rec) L = detectRelease(tr.times, tr.times.map(tm => { const v = combo('hand_stone', tm); return v == null ? null : v / STONE_CM; }), H ?? 0);
    const msgs = [];
    if (H != null) { await ctx.setMarker('hack', H); msgs.push(`H (empieza el avance) en ${(H / 1000).toFixed(2).replace('.', ',')} s`); }
    if (L != null) { await ctx.setMarker('release', L); msgs.push(`L (liberación) en ${(L / 1000).toFixed(2).replace('.', ',')} s`); }
    if (!msgs.length) { toast('No encuentro el impulso ni la liberación en este vídeo. Márcalos a mano desde el menú ⋮.', { ms: 6000 }); return; }
    const missL = L == null ? (tr && rec ? ' La liberación no se ve: la mano no suelta la piedra antes de que acabe el vídeo.' : ' Para la liberación hacen falta el esqueleto y la piedra.') : '';
    toast(`Marcas puestas: ${msgs.join(' y ')}. Revísalas.${missL}`, { type: 'success', ms: 7000 });
  }

  async function more() {
    const vm = viewMode(), other = vm === 'lado' ? 'frente' : 'lado';
    const nfix = rec ? Object.keys(rec.overrides || {}).length : 0;
    const r = await actions('Análisis con IA', [
      { id: 'mode', label: `Ver como vídeo ${MODES[other].label.toLowerCase()}`, icon: 'arrow-left-right' },
      ...(rec ? [{ id: 'rerun', label: 'Repetir el análisis del cuerpo', icon: 'rotate-ccw' }] : []),
      ...(nfix ? [{ id: 'unfix', label: 'Quitar todas mis correcciones', icon: 'undo-2' }] : []),
      ...(tr ? [{ id: 'retrack', label: 'Volver a marcar la piedra', icon: 'circle' }] : []),
      ...(rec ? [{ id: 'del', label: 'Borrar el análisis del cuerpo', icon: 'trash-2', danger: true }] : []),
      ...(tr ? [{ id: 'delstone', label: 'Borrar el seguimiento de la piedra', icon: 'trash-2', danger: true }] : [])
    ]);
    if (r === 'mode') {
      mode = other; setPref('ai-mode', mode);
      if (rec) rec = await poses.set({ ...rec, mode: other });
      if (tr) tr = await stones.set({ ...tr, mode: other });
      sel = null; recompute(); paint(); player.redraw();
    }
    if (r === 'rerun') {
      if (nfix && !await confirmSheet('¿Repetir el análisis?', `Se perderán las correcciones de ${nfix === 1 ? '1 fotograma' : nfix + ' fotogramas'}.`, { ok: 'Repetir', danger: true })) return;
      mode = rec.mode; rec = null; run();
    }
    if (r === 'unfix') { rec = await poses.set({ ...rec, overrides: {} }); recompute(); paint(); player.redraw(); toast('Correcciones quitadas'); }
    if (r === 'retrack') startSeed();
    if (r === 'del') {
      if (!await confirmSheet('¿Borrar el análisis del cuerpo?', 'Se borran el esqueleto y las correcciones de este vídeo. Los dibujos, los ángulos guiados y la piedra no se tocan.', { ok: 'Borrar', danger: true })) return;
      stopInteraction(); await poses.remove(videoId); rec = null; ser = null; paint(); player.redraw();
    }
    if (r === 'delstone') {
      if (!await confirmSheet('¿Borrar el seguimiento de la piedra?', 'Se borra la trayectoria de la piedra de este vídeo. Lo demás no se toca.', { ok: 'Borrar', danger: true })) return;
      stopInteraction(); await stones.remove(videoId); tr = null; paint(); player.redraw();
    }
  }

  // ---------- Interacción sobre el vídeo ----------
  const cv = player.canvas;
  const toNorm = e => { const b = cv.getBoundingClientRect(), r = player.rect(); return [(e.clientX - b.left - r.x) / r.w, (e.clientY - b.top - r.y) / r.h]; };
  const toScr = q => { const r = player.rect(); return [r.x + q[0] * r.w, r.y + q[1] * r.h]; };
  function capture(on) {
    // en el móvil el panel queda debajo del vídeo: se sube para poder tocar sobre él
    if (on) { const top = player.stage.getBoundingClientRect().top; if (top < 0 || top > innerHeight * 0.5) player.stage.scrollIntoView({ block: 'start', behavior: 'instant' }); }
    cv.style.pointerEvents = on ? 'auto' : 'none'; cv.style.touchAction = on ? 'none' : 'auto';
    player.stage.parentElement?.classList.toggle('is-drawing', on);
    for (const [ev, fn] of [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onCancel]]) cv[on ? 'addEventListener' : 'removeEventListener'](ev, fn);
  }
  function stopInteraction() {
    if (!interaction) return;
    capture(false);
    interaction = null; drag = null; guided = null; seedDraft = null;
    player.setDraft(null); ctx.hint(null);
    paint(); player.redraw();
  }
  function begin(kind, hintText) {
    stopInteraction(); ctx.stopDrawing(); player.pause();
    interaction = kind; capture(true); paint(); player.redraw();
    ctx.hint(hintText, () => stopInteraction());
  }
  const startFix = () => rec && begin('fix', 'Corregir puntos: arrastra cualquier punto a su sitio. Avanza fotograma a fotograma y repite.');
  const startSeed = () => begin('seed', 'Seguir la piedra: toca el centro de la piedra y, sin soltar, arrastra hasta su borde.');
  const startStoneFix = () => tr && begin('stonefix', 'Corregir piedra: arrastra la piedra a su sitio en este fotograma. La app vuelve a seguirla desde aquí.');
  async function startGuided() {
    const r = await actions('Ángulo guiado: ¿qué quieres medir?', GUIDED.map(g => ({ id: g.id, label: `${g.label} (${g.steps.join(' · ')})`, icon: g.degree ? 'inclinacion' : 'drafting-compass' })));
    if (!r) return;
    guided = null;
    begin('guided', '');
    guided = { def: GUIDED.find(g => g.id === r), pts: [] };
    guidedHint();
  }
  const guidedHint = () => ctx.hint(`Ángulo guiado (${guided.def.label.toLowerCase()}): toca ${guided.def.steps[guided.pts.length]}. Paso ${guided.pts.length + 1} de ${guided.def.steps.length}.`, () => stopInteraction());

  function onDown(e) {
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (er) { /* puntero ya suelto */ }
    const n = toNorm(e);
    if (interaction === 'fix') {
      const i = indexAt(rec, player.currentTime), p = pointsAt(rec, i);
      if (!p) { toast('En este fotograma no hay esqueleto que corregir. Usa «Ángulo guiado».'); return; }
      const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
      let best = -1, bd = 1e9;
      for (const k of KEY_POINTS) { const s = toScr(p[k]); const d = Math.hypot(s[0] - x, s[1] - y); if (d < bd) { bd = d; best = k; } }
      if (bd > 36) return;
      drag = { idx: best, frame: i, xy: p[best].slice(0, 2) };
      player.redraw();
    } else if (interaction === 'guided') {
      guided.pts.push(n); guided.moving = true; previewGuided();
    } else if (interaction === 'seed') {
      seedDraft = { x: n[0], y: n[1], r: 0, down: true }; player.redraw();
    } else if (interaction === 'stonefix') {
      const i = stoneIndexAt(tr, player.currentTime), s = stoneAt(tr, i);
      const r = s ? s[2] : (tr.seed?.r || 0.04);
      seedDraft = { x: n[0], y: n[1], r, down: true, fix: true }; player.redraw();
    }
  }
  function onMove(e) {
    const n = toNorm(e);
    if (interaction === 'fix' && drag) { drag.xy = n; player.redraw(); }
    if (interaction === 'guided' && guided?.moving) { guided.pts[guided.pts.length - 1] = n; previewGuided(); }
    if (interaction === 'seed' && seedDraft?.down) { const r = player.rect(); seedDraft.r = Math.hypot((n[0] - seedDraft.x) * r.w, (n[1] - seedDraft.y) * r.h) / r.w; player.redraw(); }
    if (interaction === 'stonefix' && seedDraft?.down) { seedDraft.x = n[0]; seedDraft.y = n[1]; player.redraw(); }
  }
  async function onUp() {
    if (interaction === 'fix' && drag) {
      const d = drag; drag = null;
      const clamp = v => Math.min(1, Math.max(0, v));
      rec = await poses.setOverride(videoId, d.frame, d.idx, [clamp(d.xy[0]), clamp(d.xy[1])]);
      recompute(); paintChart(); live(); player.redraw();
      toast(`${POINT_NAMES[d.idx] || 'Punto'} corregido en este fotograma`, { ms: 2000 });
    }
    if (interaction === 'guided' && guided?.moving) {
      guided.moving = false;
      const def = guided.def;
      if (guided.pts.length < def.steps.length) { guidedHint(); return; }
      const P = guided.pts;
      const a = def.degree
        ? { tool: 'degree', color: '#FFD618', thickness: 4, points: [P[0], P[1]], label: def.label }
        : { tool: 'angle', color: '#FFD618', thickness: 4, points: [P[1], P[0], P[2]], label: def.label };
      guided = null; player.setDraft(null);
      await ctx.addAnnotation(a);
      stopInteraction();
      toast(`${def.label} medido y guardado en los dibujos`, { type: 'success' });
    }
    if ((interaction === 'seed' || interaction === 'stonefix') && seedDraft?.down) {
      const sd = seedDraft; seedDraft = null;
      const kind = interaction;
      if (kind === 'seed' && sd.r < 0.012) {
        // un toque sin arrastrar: tamaño por defecto, avisando
        sd.r = 0.035;
        toast('He supuesto el tamaño de la piedra. Si el círculo no la cubre, vuelve a marcarla arrastrando hasta su borde.', { ms: 6000 });
      }
      const seed = { t: player.currentTime, x: sd.x, y: sd.y, r: sd.r };
      capture(false); interaction = null; ctx.hint(null);
      if (kind === 'seed') track(seed);
      else track(seed, { onlyForward: true, base: tr });
    }
  }
  function onCancel() { drag = null; seedDraft = null; if (guided) guided.moving = false; player.redraw(); }
  function previewGuided() {
    const P = guided.pts, def = guided.def;
    let a;
    if (def.degree) a = P.length >= 2 ? { tool: 'degree', color: '#FFD618', thickness: 4, points: [P[0], P[1]], label: def.label } : { tool: 'circle', color: '#FFD618', thickness: 3, points: [P[0], [P[0][0] + 0.008, P[0][1]]] };
    else if (P.length === 1) a = { tool: 'circle', color: '#FFD618', thickness: 3, points: [P[0], [P[0][0] + 0.008, P[0][1]]] };
    else if (P.length === 2) a = { tool: 'line', color: '#FFD618', thickness: 4, points: [P[0], P[1]] };
    else a = { tool: 'angle', color: '#FFD618', thickness: 4, points: [P[1], P[0], P[2]], label: def.label };
    player.setDraft(a);
  }

  // ---------- Arranque ----------
  const offTime = player.on('time', live);
  Promise.all([poses.get(videoId), stones.get(videoId)]).then(([r, s]) => {
    rec = r || null; tr = s || null;
    if (rec) mode = rec.mode; else if (tr?.mode) mode = tr.mode;
    recompute(); paint(); player.redraw();
  });

  return {
    get visible() { return (!!rec && show) || (!!tr && showStone); },
    overlay, stopInteraction,
    exportOverlay() {
      const r = rec && show ? rec : null, s = tr && showStone ? tr : null, dr = dir;
      if (!r && !s) return null;
      return (c, o, t) => {
        if (r) drawPose(c, o, pointsAt(r, indexAt(r, t)), r.mode, dr);
        if (s) drawStone(c, o, s, stoneIndexAt(s, t));
      };
    },
    destroy() {
      running?.abort(); stopInteraction(); offTime();
      player.overlays = player.overlays.filter(f => f !== overlay);
    }
  };
}
