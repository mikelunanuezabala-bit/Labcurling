// S11 Reproductor + S12 Dibujo + S14 Grabar comentario de voz.
import { videos, athletes, annotations, calibrations, markers, voiceovers, notes, meta } from '../db.js';
import { Player, mountControls, PHASES, phaseName } from '../player.js';
import { DrawController, TOOLS, COLORS, WEIGHTS } from '../draw.js';
import { VoiceoverRecorder } from '../voiceover.js';
import { esc, toast, actions, fieldSheet, sheet, confirmSheet, fmtShort, fmtDur, emptyState } from '../ui.js';
import { mountNotes } from './notes.js';
import { mountAi } from './ai.js';
import { icon } from '../icons.js';
import { editVideo, exportFlow, videoName } from '../actions.js';

const prefs = (() => { try { return JSON.parse(localStorage.getItem('draw-prefs')) || {}; } catch (e) { return {}; } })();
const savePrefs = () => { try { localStorage.setItem('draw-prefs', JSON.stringify(prefs)); } catch (e) {} };

export async function renderViewer(id) {
  const root = document.getElementById('app');
  const v = await videos.get(id);
  if (!v) { root.innerHTML = emptyState('film', 'Este vídeo no existe', 'Puede que se haya borrado.', '<a class="btn btn--primary" href="#/">Volver al inicio</a>'); return; }
  const blob = await videos.blob(id);
  const ath = v.athlete_id ? await athletes.get(v.athlete_id) : null;
  const back = v.athlete_id ? `#/d/${v.athlete_id}` : '#/modelos';
  root.dataset.theme = 'dark';
  document.documentElement.dataset.theme = 'dark';
  if (!blob) {
    root.innerHTML = `<header class="header"><a class="ibtn" href="${back}" aria-label="Volver">${icon('chevron-left')}</a><h1 class="t-lg header__title">${esc(videoName(v, ath?.name))}</h1></header>` +
      emptyState('cloud-off', 'No encuentro el archivo de este vídeo', 'Puede que venga de una copia de seguridad sin vídeos. Los dibujos siguen guardados.');
    return;
  }

  const style = { tool: null, color: prefs.color || COLORS[0].v, thickness: prefs.thickness || 4, lastTool: prefs.lastTool || 'angle' };
  let rec = null;   // grabación de comentario en curso
  let tempAnns = []; // dibujos hechos durante el comentario

  root.innerHTML = `
    <header class="header header--dark">
      <a class="ibtn" href="${back}" aria-label="Volver">${icon('chevron-left')}</a>
      <h1 class="t-sm header__title truncate" style="font-weight:700">${esc(videoName(v, ath?.name))}<span class="t-muted" style="font-weight:500"> · ${fmtShort(v.recorded_at)}</span></h1>
      <button class="ibtn" data-cmp aria-label="Comparar con otro vídeo">${icon('columns-2')}</button>
      <button class="ibtn" data-mic aria-label="Grabar comentario de voz">${icon('mic')}</button>
      <button class="ibtn" data-more aria-label="Más opciones">${icon('ellipsis-vertical')}</button>
    </header>
    <div class="viewer">
      <div class="viewer__stage">
        <div data-stage></div>
        <span class="frame-info num" data-finfo aria-hidden="true"></span>
      </div>
      <div class="viewer__side">
        <div class="recbar" data-recbar hidden></div>
        <div class="drawbar">
          <button class="btn btn--sm drawbar__toggle" data-drawtoggle aria-pressed="false">${icon('pencil')}Dibujar</button>
          <span class="drawbar__spacer"></span>
          <button class="ibtn" data-undo aria-label="Deshacer el último dibujo">${icon('undo-2')}</button>
          <button class="ibtn" data-clear aria-label="Borrar todos los dibujos">${icon('eraser')}</button>
        </div>
        <div class="toolbar__tools drawtools" role="toolbar" aria-label="Herramientas de dibujo" data-tools hidden>
          ${TOOLS.map(t => `<button class="ibtn" data-tool="${t.id}" aria-label="${t.label}" aria-pressed="false" title="${t.label}">${icon(t.icon)}</button>`).join('')}
        </div>
        <div class="toolbar__colors" data-colors hidden>
          <span class="swatches" role="radiogroup" aria-label="Color">${COLORS.map(c => `<button class="swatch" role="radio" data-color="${c.v}" aria-label="${c.label}" style="background:${c.v}"></button>`).join('')}</span>
          <span class="weights" role="radiogroup" aria-label="Grosor">${WEIGHTS.map(w => `<button class="weight" role="radio" data-w="${w.id}" aria-label="${w.label}"><span style="height:${w.id}px"></span></button>`).join('')}</span>
        </div>
        <p class="drawhint t-xs t-muted" data-hint hidden></p>
        <div class="aihint" data-aihint role="status" hidden></div>
        <div data-controls></div>
        <section class="ai card" data-ai aria-label="Análisis con IA"></section>
        <section class="notes" data-notes aria-label="Notas"></section>
        <section class="vo-list" data-vos aria-label="Comentarios de voz"></section>
      </div>
    </div>`;
  const q = s => root.querySelector(s);

  const player = new Player(q('[data-stage]'), { blob, meta: v });
  const [anns, calib, mks] = await Promise.all([annotations.byVideo(id), calibrations.get(id), markers.byVideo(id)]);
  let annList = anns;
  player.setAnnotations(annList); player.setCalib(calib); player.setMarkers(mks);
  try { await player.ready; } catch (e) {
    q('[data-stage]').innerHTML = emptyState('triangle-alert', 'No puedo reproducir este vídeo', 'Este formato no se puede abrir en este navegador.');
  }
  // Volver donde te quedaste. La posición se escribe al instante en localStorage (sobrevive a recargas y cierres)
  // y, con un pequeño retraso, en la base de datos (para las copias de seguridad).
  const posKey = 'pos:' + id;
  let quick = null;
  try { quick = JSON.parse(localStorage.getItem(posKey)); } catch (e) {}
  const lastT = quick?.t ?? v.last_t, lastRate = quick?.r ?? v.last_rate;
  if (lastT > 0 && lastT < player.duration - 0.05) player.seek(lastT, { silent: true });
  if (lastRate && lastRate !== 1) player.video.playbackRate = lastRate;
  const savePos = () => videos.update(id, { last_t: player.currentTime, last_rate: player.rate }).catch(() => {});
  const savePosNow = () => { try { localStorage.setItem(posKey, JSON.stringify({ t: player.currentTime, r: player.rate })); } catch (e) {} };
  let posTimer = null;
  const offPos = player.on('state', () => { if (!player.paused) return; savePosNow(); clearTimeout(posTimer); posTimer = setTimeout(savePos, 400); });
  const controls = mountControls(q('[data-controls]'), player);

  const finfo = q('[data-finfo]');
  const offTime = player.on('time', () => {
    finfo.textContent = `Fotograma ${player.frame} · ${player.currentTime.toFixed(2).replace('.', ',')} s · ${player.fps} fps`;
  });
  player.emit('time');

  // ---------- Dibujo ----------
  const hint = q('[data-hint]');
  const hints = {
    angle: 'Arrastra desde la articulación hasta el primer punto. Luego toca o arrastra el segundo punto.',
    degree: 'Arrastra una línea: verás su inclinación respecto a la horizontal.',
    ruler: calib ? 'Arrastra para medir.' : 'Primero marca algo que conozcas (la escoba, una línea de la pista) y escribe cuánto mide.',
    text: 'Toca donde quieras escribir.',
    free: 'Dibuja con el dedo.'
  };
  const dc = new DrawController(player.canvas, {
    getRect: () => player.rect(),
    getStyle: () => style,
    onDraft: d => player.setDraft(d),
    onText: async () => { const r = await fieldSheet('Texto', [{ name: 't', label: 'Escribe el texto', value: '' }], { ok: 'Añadir' }); return r?.t; },
    onCommit: async a => {
      if (a.tool === 'ruler' && !player.calib) {
        const r = await fieldSheet('¿Cuánto mide lo que has marcado?', [
          { name: 'len', label: 'Medida real', type: 'number', value: '', min: 0, step: 'any' },
          { name: 'unit', label: 'Unidad', type: 'select', value: 'cm', options: [{ value: 'cm', label: 'centímetros' }, { value: 'm', label: 'metros' }] }
        ], { ok: 'Calibrar', validate: d => !(d.len > 0) ? { len: 'Escribe una medida mayor que 0.' } : null });
        if (!r) return;
        const c = { p1: a.points[0], p2: a.points[1], real_length: r.len, unit: r.unit };
        await calibrations.set(id, c); player.setCalib(c);
        a = { ...a, is_reference: true, real_length: r.len, unit: r.unit };
        hints.ruler = 'Arrastra para medir.'; hint.textContent = hints.ruler;
      }
      await addAnn(a);
    }
  });
  // Guarda un dibujo (o lo añade al comentario de voz si se está grabando)
  async function addAnn(a) {
    if (rec) { tempAnns = [...tempAnns, a]; player.setTemp(tempAnns); rec.log('ann-add', { a }); return; }
    const saved = await annotations.add(id, a);
    annList = [...annList, saved]; player.setAnnotations(annList);
  }
  dc.enable(false);
  const setTool = t => {
    if (t) aiUi?.stopInteraction();
    style.tool = t;
    if (t) { style.lastTool = t; prefs.lastTool = t; savePrefs(); }
    dc.enable(!!t);
    root.querySelectorAll('[data-tool]').forEach(b => { const on = b.dataset.tool === t; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
    const tg = q('[data-drawtoggle]'); tg.classList.toggle('is-active', !!t); tg.setAttribute('aria-pressed', String(!!t));
    q('[data-colors]').hidden = !t; q('[data-tools]').hidden = !t;
    hint.hidden = !t || !hints[t]; hint.textContent = hints[t] || '';
    q('[data-stage]').classList.toggle('is-drawing', !!t);
  };
  const paintStyle = () => {
    root.querySelectorAll('[data-color]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.color === style.color)));
    root.querySelectorAll('[data-w]').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.w === style.thickness)));
  };
  paintStyle();
  q('[data-drawtoggle]').onclick = () => setTool(style.tool ? null : style.lastTool);
  q('[data-tools]').onclick = e => { const b = e.target.closest('[data-tool]'); if (b) setTool(style.tool === b.dataset.tool ? null : b.dataset.tool); };
  q('[data-colors]').onclick = e => {
    const c = e.target.closest('[data-color]'), w = e.target.closest('[data-w]');
    if (c) { style.color = c.dataset.color; prefs.color = style.color; }
    if (w) { style.thickness = +w.dataset.w; prefs.thickness = style.thickness; }
    savePrefs(); paintStyle();
  };
  q('[data-undo]').onclick = async () => {
    if (rec) { if (tempAnns.length) { tempAnns = tempAnns.slice(0, -1); player.setTemp(tempAnns); rec.log('ann-undo'); } return; }
    const last = annList[annList.length - 1];
    if (!last) { toast('No hay dibujos que deshacer'); return; }
    await annotations.remove(last.id);
    if (last.is_reference) { await calibrations.remove(id); player.setCalib(null); hints.ruler = 'Primero marca algo que conozcas (la escoba, una línea de la pista) y escribe cuánto mide.'; }
    annList = annList.slice(0, -1); player.setAnnotations(annList);
  };
  q('[data-clear]').onclick = async () => {
    if (rec) { tempAnns = []; player.setTemp([]); rec.log('ann-clear'); return; }
    if (!annList.length) return;
    const n = annList.length;
    if (!await confirmSheet('¿Borrar todos los dibujos?', `Se borrarán ${n === 1 ? '1 dibujo' : n + ' dibujos'} de este vídeo.`, { ok: 'Borrar', danger: true })) return;
    await annotations.clear(id); await calibrations.remove(id);
    annList = []; player.setAnnotations([]); player.setCalib(null);
  };

  // ---------- Análisis con IA ----------
  const aihint = q('[data-aihint]');
  const aiUi = mountAi(q('[data-ai]'), {
    videoId: id, player, blob, meta: v,
    stopDrawing: () => { if (style.tool) setTool(null); },
    addAnnotation: addAnn,
    setMarker: async (phase, ms) => { await markers.set(id, phase, ms); player.setMarkers(await markers.byVideo(id)); },
    hint: (text, onCancel) => {
      aihint.hidden = !text;
      aihint.innerHTML = text ? `<span>${esc(text)}</span>${onCancel ? '<button class="btn btn--sm btn--secondary" data-aicancel>Cancelar</button>' : ''}` : '';
      if (text && onCancel) aihint.querySelector('[data-aicancel]').onclick = onCancel;
    }
  });

  // ---------- Notas ----------
  const notesUi = mountNotes(q('[data-notes]'), { videoId: id, player });

  // ---------- Comentarios guardados ----------
  const drawVos = async () => {
    const vos = await voiceovers.byVideo(id);
    q('[data-vos]').innerHTML = vos.length ? `<h2 class="t-sm vo-list__h">Comentarios de voz</h2>` + vos.map(x =>
      `<a class="vo-item" href="#/vo/${x.id}">${icon('mic')}<span>Comentario · ${fmtShort(x.created_at)} ${new Date(x.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span><span class="num t-muted">${fmtDur(x.duration_ms)}</span></a>`).join('') : '';
  };
  drawVos();

  // ---------- Grabar comentario ----------
  const recbar = q('[data-recbar]');
  let timer = null;
  const paintRec = () => {
    if (!rec) { recbar.hidden = true; return; }
    const paused = rec.state === 'paused';
    recbar.hidden = false;
    const s = Math.floor(rec.now() / 1000);
    recbar.innerHTML = `<span class="rec ${paused ? 'is-paused' : ''}" role="status"><span class="rec__dot"></span><span class="rec__time num">${paused ? 'En pausa' : 'Grabando'} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</span></span>
      <button class="ibtn ibtn--onvideo" data-rp aria-label="${paused ? 'Seguir grabando' : 'Pausar la grabación'}">${icon(paused ? 'mic' : 'pause')}</button>
      <button class="btn btn--record-stop" data-rs>${icon('circle-stop')}Terminar</button>`;
    recbar.querySelector('[data-rp]').onclick = () => { paused ? rec.resume() : rec.pause(); paintRec(); };
    recbar.querySelector('[data-rs]').onclick = stopRec;
  };
  // Borrador: cada segundo se guarda lo grabado, por si se cierra la app o se bloquea el móvil.
  const saveDraft = () => { if (rec) { const sn = rec.snapshot(); meta.set('vo_draft', { ...sn, video_id: id, saved_at: new Date().toISOString() }).catch(() => {}); } };
  const clearDraft = () => meta.set('vo_draft', null).catch(() => {});
  const saveVo = async out => voiceovers.create({ video_id: id, video_ids: [id], layout: 'single', duration_ms: out.duration_ms, events: out.events, init: out.init, mime: out.mime }, out.blob);
  const offerDraft = async () => {
    const d = await meta.get('vo_draft');
    if (!d || d.video_id !== id || !d.blob?.size) return;
    // la respuesta se apunta al instante (localStorage) para no volver a preguntar aunque se recargue enseguida
    const answered = (() => { try { return localStorage.getItem('vo_draft_answered'); } catch (e) { return null; } })();
    if (answered && answered === d.saved_at) { clearDraft(); return; }
    const keep = await confirmSheet('Hay un comentario sin terminar', `Se cortó la grabación de ${Math.round(d.duration_ms / 1000)} s (la app se cerró o el móvil se bloqueó). ¿Quieres guardarlo?`, { ok: 'Guardarlo' });
    try { localStorage.setItem('vo_draft_answered', d.saved_at || ''); } catch (e) {}
    if (keep) { await saveVo(d); drawVos(); toast('Comentario recuperado', { type: 'success' }); }
    await clearDraft();
  };
  const startRec = async () => {
    if (!VoiceoverRecorder.supported()) { toast('Este navegador no permite grabar audio.', { type: 'error' }); return; }
    if (rec) return;
    const ok = await confirmSheet('Grabar comentario de voz', 'Habla y dibuja mientras lo explicas. Se guardan tu voz y todo lo que hagas en el vídeo. Puedes pausar cuando quieras.', { ok: 'Empezar' });
    if (!ok) return;
    try {
      player.setLoop(false);
      rec = new VoiceoverRecorder(player);
      await rec.start();
      rec.onchunk = saveDraft;
      tempAnns = []; player.setTemp([]);
      q('[data-mic]').classList.add('is-active');
      timer = setInterval(paintRec, 500); paintRec();
    } catch (e) {
      rec = null;
      toast(e.name === 'NotAllowedError' ? 'Para grabar necesito el micrófono. Actívalo en los ajustes del navegador.' : 'No he podido empezar a grabar.', { type: 'error', ms: 6000 });
    }
  };
  async function stopRec() {
    if (!rec) return;
    clearInterval(timer);
    const r = rec; rec = null; paintRec();
    q('[data-mic]').classList.remove('is-active');
    player.pause();
    const out = await r.stop();
    player.setTemp([]); tempAnns = [];
    clearDraft();
    if (out.duration_ms < 800) { toast('Comentario demasiado corto: no se ha guardado.'); return; }
    const vo = await saveVo(out);
    drawVos();
    toast('Comentario guardado', { type: 'success', action: 'Ver', onAction: () => { location.hash = '#/vo/' + vo.id; } });
  }
  q('[data-mic]').onclick = () => rec ? stopRec() : startRec();
  offerDraft();
  const onHide = () => {
    if (document.visibilityState !== 'hidden') return;
    savePosNow(); savePos(); notesUi.flush();
    if (rec && rec.state === 'recording') { rec.pause(); paintRec(); saveDraft(); }
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onHide);

  // ---------- Más opciones ----------
  q('[data-cmp]').onclick = () => { location.hash = '#/c/' + id; };
  q('[data-more]').onclick = async () => {
    const cur = await videos.get(id);
    const r = await actions('Opciones del vídeo', [
      ...PHASES.map(p => ({ id: 'mk:' + p.id, label: `Marcar ${phaseName(p.id).toLowerCase()} aquí`, icon: 'flag' })),
      { id: 'export', label: aiUi.visible ? 'Exportar vídeo con dibujos y análisis' : 'Exportar vídeo con dibujos', icon: 'download' },
      { id: 'edit', label: 'Título, etiquetas y fps', icon: 'tag' },
      { id: 'ref', label: cur.is_reference ? 'Quitar de Modelos' : 'Guardar como modelo', icon: 'star' },
      { id: 'trash', label: 'Mover a la papelera', icon: 'trash-2', danger: true }
    ]);
    if (!r) return;
    if (r.startsWith('mk:')) {
      const phase = r.slice(3);
      await markers.set(id, phase, player.currentTime * 1000);
      player.setMarkers(await markers.byVideo(id));
      toast(`${phaseName(phase)} marcado en el fotograma ${player.frame}`, { type: 'success' });
    }
    if (r === 'export') exportFlow(cur, { defaultRate: player.rate <= 1 ? player.rate : 1, overlay: aiUi.exportOverlay() });
    if (r === 'edit') { const nv = await editVideo(cur); if (nv) { player.fps = nv.fps; player.meta = nv; root.querySelector('h1').firstChild.textContent = videoName(nv, ath?.name); player.emit('time'); } }
    if (r === 'ref') { await videos.update(id, { is_reference: !cur.is_reference }); toast(cur.is_reference ? 'Quitado de Modelos' : 'Guardado en Modelos', { type: 'success' }); }
    if (r === 'trash') {
      await videos.trash(id);
      toast('Vídeo movido a la papelera', { action: 'Deshacer', onAction: async () => { await videos.restore(id); location.hash = '#/v/' + id; } });
      location.hash = back;
    }
  };

  return () => {
    // Al salir de la pantalla nunca se pierde nada: se guarda la posición, las notas y el comentario en curso.
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onHide);
    clearTimeout(posTimer); offPos();
    savePosNow(); savePos(); notesUi.flush(); notesUi.destroy();
    if (rec) {
      const r = rec; rec = null;
      r.stop().then(async out => {
        clearDraft();
        if (out.duration_ms >= 800) { const vo = await saveVo(out); toast('Comentario guardado al salir', { type: 'success', action: 'Ver', onAction: () => { location.hash = '#/vo/' + vo.id; } }); }
      }).catch(() => {});
    }
    clearInterval(timer);
    aiUi.destroy(); offTime(); controls.destroy(); player.destroy();
  };
}
