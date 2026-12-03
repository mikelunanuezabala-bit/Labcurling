// S03 Biblioteca del deportista y S08 Papelera.
import { athletes, videos } from '../db.js';
import { esc, emptyState, toast, actions, confirmSheet } from '../ui.js';
import { icon } from '../icons.js';
import { gridHtml } from './grid.js';
import { importVideos } from '../actions.js';
import { athleteForm } from './home.js';
import { mountAthleteNotes } from './notes.js';
import { backupFlow } from './settings.js';

export async function renderAthlete(id) {
  const root = document.getElementById('app');
  let selecting = false;
  const selected = new Set();
  let notesField = null;
  const draw = async () => {
    await notesField?.flush(); notesField?.destroy(); notesField = null;
    const a = await athletes.get(id);
    if (!a) { root.innerHTML = emptyState('users', 'Este deportista no existe', 'Puede que se haya borrado.', '<a class="btn btn--primary" href="#/">Volver al inicio</a>'); return; }
    const list = await videos.list({ athleteId: id });
    root.innerHTML = `
      <header class="header">
        <a class="ibtn" href="#/" aria-label="Volver">${icon('chevron-left')}</a>
        <h1 class="t-lg header__title truncate">${esc(a.name)}</h1>
        ${list.length ? `<button class="btn btn--ghost btn--sm" data-select>${selecting ? 'Cancelar' : 'Seleccionar'}</button>` : ''}
        <button class="ibtn" data-more aria-label="Más opciones">${icon('ellipsis-vertical')}</button>
      </header>
      ${a.archived ? '<div class="banner">Deportista archivado</div>' : ''}
      <div class="pad row-actions">
        <button class="btn btn--primary" data-rec>${icon('camera')}Grabar</button>
        <button class="btn btn--secondary" data-import>${icon('upload')}Importar</button>
      </div>
      <div class="pad pad--tight" data-anotes></div>
      <main class="content">${list.length ? gridHtml(list, { selected, selecting }) :
        emptyState('video', 'Sin vídeos todavía', 'Graba una salida o importa un vídeo de tu galería.')}</main>
      ${selecting ? `<div class="selbar" role="region" aria-label="Selección">
        <span class="t-sm" style="font-weight:700" aria-live="polite">${selected.size === 1 ? '1 seleccionado' : selected.size + ' seleccionados'}</span>
        <span class="wrap">
          <button class="btn btn--primary" data-compare ${selected.size === 2 ? '' : 'disabled'}>${icon('columns-2')}Comparar</button>
          <button class="ibtn" data-trash aria-label="Mover a la papelera" ${selected.size ? '' : 'disabled'}>${icon('trash-2')}</button>
        </span></div>` : ''}`;
    const q = s => root.querySelector(s);
    notesField = await mountAthleteNotes(q('[data-anotes]'), id);
    q('[data-rec]').onclick = async () => { if (await importVideos({ athlete_id: id }, { capture: true })) draw(); };
    q('[data-import]').onclick = async () => { if (await importVideos({ athlete_id: id })) draw(); };
    const sb = q('[data-select]');
    if (sb) sb.onclick = () => { selecting = !selecting; selected.clear(); draw(); };
    root.querySelectorAll('[data-vid]').forEach(b => b.onclick = () => {
      const vid = b.dataset.vid;
      if (!selecting) { location.hash = '#/v/' + vid; return; }
      if (selected.has(vid)) selected.delete(vid);
      else selected.add(vid);
      draw().then(() => root.querySelector(`[data-vid="${vid}"]`)?.focus());
    });
    const cmp = q('[data-compare]');
    if (cmp) cmp.onclick = () => { const [x, y] = [...selected]; location.hash = `#/c/${x}/${y}`; };
    const tr = q('[data-trash]');
    if (tr) tr.onclick = async () => {
      const ids = [...selected];
      for (const v of ids) await videos.trash(v);
      selecting = false; selected.clear(); await draw();
      toast(ids.length === 1 ? 'Vídeo movido a la papelera' : `${ids.length} vídeos movidos a la papelera`, {
        action: 'Deshacer', onAction: async () => { for (const v of ids) await videos.restore(v); draw(); }
      });
    };
    q('[data-more]').onclick = async () => {
      const r = await actions(a.name, [
        { id: 'edit', label: 'Editar datos', icon: 'pencil' },
        { id: 'backup', label: 'Copia de seguridad de este deportista', icon: 'save' },
        { id: 'archive', label: a.archived ? 'Recuperar del archivo' : 'Archivar', icon: 'archive' },
        { id: 'delete', label: 'Borrar deportista y sus vídeos', icon: 'trash-2', danger: true }
      ]);
      if (r === 'edit') { const d = await athleteForm(a); if (d) { await athletes.save({ ...a, ...d }); toast('Datos guardados', { type: 'success' }); draw(); } }
      if (r === 'backup') backupFlow({ athleteId: a.id, name: a.name });
      if (r === 'archive') { await athletes.save({ ...a, archived: !a.archived }); draw(); }
      if (r === 'delete') {
        const ok = await confirmSheet(`¿Borrar a ${a.name}?`, `Se borrarán para siempre sus ${list.length} vídeos, dibujos y comentarios. No se puede deshacer.`, { ok: 'Borrar', danger: true });
        if (ok) { await athletes.remove(a.id); toast('Deportista borrado'); location.hash = '#/'; }
      }
    };
  };
  await draw();
  const onHide = () => { if (document.visibilityState === 'hidden') notesField?.flush(); };
  document.addEventListener('visibilitychange', onHide);
  return () => { document.removeEventListener('visibilitychange', onHide); notesField?.flush(); notesField?.destroy(); };
}

export async function renderTrash() {
  const root = document.getElementById('app');
  const draw = async () => {
    const list = await videos.list({ trashed: true });
    root.innerHTML = `
      <header class="header">
        <a class="ibtn" href="#/" aria-label="Volver">${icon('chevron-left')}</a>
        <h1 class="t-lg header__title">Papelera</h1>
        ${list.length ? '<button class="btn btn--danger btn--sm" data-empty>Vaciar</button>' : ''}
      </header>
      <p class="pad t-sm t-muted" style="margin:0">Toca un vídeo para recuperarlo o borrarlo del todo.</p>
      <main class="content">${list.length ? gridHtml(list, { trashed: true }) : emptyState('trash-2', 'La papelera está vacía', 'Los vídeos que borres aparecerán aquí hasta que vacíes la papelera.')}</main>`;
    const e = root.querySelector('[data-empty]');
    if (e) e.onclick = async () => {
      if (await confirmSheet(`¿Borrar ${list.length === 1 ? '1 vídeo' : list.length + ' vídeos'} para siempre?`, 'Se borrarán también sus dibujos y comentarios. No se puede deshacer.', { ok: 'Borrar', danger: true })) {
        await videos.emptyTrash(); toast('Papelera vaciada'); draw();
      }
    };
    root.querySelectorAll('[data-vid]').forEach(b => b.onclick = async () => {
      const r = await actions('Vídeo en la papelera', [
        { id: 'restore', label: 'Recuperar', icon: 'rotate-ccw' },
        { id: 'purge', label: 'Borrar para siempre', icon: 'trash-2', danger: true }
      ]);
      if (r === 'restore') { await videos.restore(b.dataset.vid); toast('Vídeo recuperado', { type: 'success' }); draw(); }
      if (r === 'purge') { await videos.purge(b.dataset.vid); toast('Vídeo borrado'); draw(); }
    });
  };
  await draw();
}
