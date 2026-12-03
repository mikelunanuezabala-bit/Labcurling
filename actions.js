// Acciones compartidas entre pantallas: importar, editar datos de un vídeo, exportar.
import { videos, athletes, annotations, calibrations } from './db.js';
import { readVideo, pickFiles } from './media.js';
import { toast, fieldSheet, sheet, esc, shareFile } from './ui.js';
import { exportMp4, exportSupported } from './export.js';
import { icon } from './icons.js';

const FPS_OPTIONS = [24, 25, 30, 50, 60, 120, 240].map(f => ({ value: f, label: f + ' fps' }));

// Importa (o graba con la cámara) y guarda. target = { athlete_id } o { is_reference: true }
export async function importVideos(target, { capture = false } = {}) {
  const files = await pickFiles({ capture });
  if (!files.length) return 0;
  let ok = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (files.length > 1) toast(`Importando ${i + 1} de ${files.length}…`, { ms: 2500 });
    try {
      const info = await readVideo(f);
      let fps = info.fps;
      if (!info.fps_detected) {
        const r = await fieldSheet('¿A qué velocidad se grabó?', [
          { name: 'fps', label: f.name, type: 'select', value: 30, options: FPS_OPTIONS, hint: 'No he podido detectarlo. Si es un vídeo a cámara lenta del iPhone, suele ser 120 o 240.' }
        ], { ok: 'Continuar' });
        fps = r ? +r.fps : 30;
      }
      const recorded = f.lastModified ? new Date(f.lastModified).toISOString() : new Date().toISOString();
      await videos.create({
        ...target, title: '', fps, duration_ms: info.duration_ms, width: info.width, height: info.height,
        source: capture ? 'recorded' : 'imported', thumb: info.thumb, recorded_at: recorded, size: f.size
      }, f);
      ok++;
    } catch (e) {
      console.error(e);
      if (e.name === 'QuotaExceededError') toast('No hay espacio suficiente para este vídeo.', { type: 'error' });
      else toast(`Este formato no se puede abrir (${f.name}). Prueba con un vídeo .MP4 o .MOV.`, { type: 'error', ms: 6000 });
    }
  }
  if (ok) toast(ok === 1 ? 'Vídeo añadido' : `${ok} vídeos añadidos`, { type: 'success' });
  return ok;
}

export async function editVideo(v) {
  const list = await athletes.list();
  const r = await fieldSheet('Datos del vídeo', [
    { name: 'title', label: 'Título', value: v.title, hint: 'Por ejemplo: Salida con giro de dentro' },
    { name: 'tags', label: 'Etiquetas (separadas por comas)', value: (v.tags || []).join(', ') },
    { name: 'fps', label: 'Fotogramas por segundo', type: 'select', value: v.fps, options: FPS_OPTIONS },
    { name: 'athlete_id', label: 'Deportista', type: 'select', value: v.athlete_id || '', options: [{ value: '', label: '— Ninguno (solo modelo) —' }, ...list.map(a => ({ value: a.id, label: a.name }))] },
    { name: 'is_reference', label: 'Guardar también en Modelos', type: 'checkbox', value: v.is_reference }
  ], {
    validate: d => (!d.athlete_id && !d.is_reference) ? { athlete_id: 'Elige un deportista o marca «Guardar también en Modelos».' } : null
  });
  if (!r) return null;
  const changes = {
    title: r.title.trim(), tags: r.tags.split(',').map(s => s.trim()).filter(Boolean),
    fps: +r.fps, athlete_id: r.athlete_id || null, is_reference: r.is_reference
  };
  const out = await videos.update(v.id, changes);
  toast('Datos guardados', { type: 'success' });
  return out;
}

export function videoName(v, athleteName) {
  return v.title || (athleteName ? `Vídeo de ${athleteName}` : 'Vídeo');
}

// Hoja de exportación con progreso. Para comentarios: { vo, audioBlob }.
export async function exportFlow(v, { vo, audioBlob, defaultRate = 1, overlay = null } = {}) {
  if (!exportSupported()) {
    toast('Este navegador no puede crear vídeos. Necesitas Safari de iOS 17 o posterior, o Chrome.', { type: 'error', ms: 7000 });
    return;
  }
  let rate = defaultRate, withDrawings = true;
  if (!vo) {
    const r = await fieldSheet('Exportar vídeo', [
      { name: 'rate', label: 'Velocidad', type: 'select', value: defaultRate, options: [1, 0.5, 0.25, 0.125].map(x => ({ value: x, label: { 1: 'Normal', 0.5: 'A la mitad', 0.25: 'A un cuarto', 0.125: 'A un octavo' }[x] })) },
      { name: 'draw', label: 'Incluir dibujos', type: 'checkbox', value: true }
    ], { ok: 'Exportar' });
    if (!r) return;
    rate = +r.rate; withDrawings = r.draw;
  }
  const ctrl = new AbortController();
  let setP, finish;
  const sheetDone = sheet(`<div class="pad stack" data-box>
      <h2 class="t-lg">Exportando vídeo…</h2>
      <div class="progress"><span data-bar style="width:0%"></span></div>
      <span class="t-sm t-muted num" data-pct>0 %</span>
      <div class="sheet__buttons"><button class="btn btn--secondary" data-cancel>Cancelar</button></div></div>`,
    (el, close) => {
      el.querySelector('[data-cancel]').onclick = () => { ctrl.abort(); close('cancel'); };
      setP = p => { el.querySelector('[data-bar]').style.width = (p * 100) + '%'; el.querySelector('[data-pct]').textContent = Math.round(p * 100) + ' %'; };
      finish = (html, bind) => { el.querySelector('[data-box]').innerHTML = html; bind?.(el, close); };
    }, { label: 'Exportar vídeo' });
  try {
    const blob = await videos.blob(v.id);
    if (!blob) throw new Error('No encuentro el archivo de este vídeo.');
    const [anns, calib] = await Promise.all([withDrawings ? annotations.byVideo(v.id) : [], calibrations.get(v.id)]);
    const res = await exportMp4({ blob, meta: v, anns, calib, overlay, rate, vo, audioBlob, onProgress: p => setP?.(p), signal: ctrl.signal });
    const name = `${(v.title || 'analisis').replace(/[^\w\-áéíóúñü ]/gi, '').trim().replace(/\s+/g, '_') || 'analisis'}_${new Date().toISOString().slice(0, 10)}.mp4`;
    // Se guarda en la biblioteca del mismo deportista
    await videos.create({
      athlete_id: v.athlete_id, is_reference: false, title: (vo ? 'Comentario · ' : 'Exportado · ') + (v.title || ''),
      fps: 30, duration_ms: Math.round((vo ? vo.duration_ms : v.duration_ms / rate)), width: 0, height: 0, source: 'export',
      thumb: v.thumb, recorded_at: new Date().toISOString(), size: res.blob.size
    }, res.blob);
    const note = res.wantedAudio && !res.hasAudio ? '<p class="t-sm" style="margin:0;color:var(--c-danger)">Tu navegador no puede añadir la voz al vídeo: se ha exportado con los dibujos y los movimientos, sin audio.</p>' : '';
    finish(`<h2 class="t-lg">Vídeo listo</h2><p class="t-muted" style="margin:0">También lo he guardado en la biblioteca.</p>${note}
      <div class="sheet__buttons"><button class="btn btn--secondary" data-close>Cerrar</button><button class="btn btn--primary" data-share>${icon('share-2')}Compartir</button></div>`,
      (el, close) => {
        el.querySelector('[data-close]').onclick = () => close('ok');
        el.querySelector('[data-share]').onclick = async () => { const r = await shareFile(res.blob, name); if (r === 'downloaded') toast('Vídeo descargado', { type: 'success' }); };
      });
  } catch (e) {
    if (e.name === 'AbortError') { toast('Exportación cancelada'); return; }
    console.error(e);
    finish?.(`<h2 class="t-lg">No se ha podido exportar</h2><p class="t-muted" style="margin:0">${esc(e.message || e)}</p>
      <div class="sheet__buttons"><button class="btn btn--primary" data-close>Cerrar</button></div>`, (el, close) => { el.querySelector('[data-close]').onclick = () => close('err'); });
  }
  return sheetDone;
}
