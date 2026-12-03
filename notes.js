// Notas: se guardan solas mientras escribes (sin botón de guardar).
import { notes } from '../db.js';
import { esc, toast, fieldSheet, actions } from '../ui.js';
import { icon } from '../icons.js';

// Cuadro de texto con guardado automático. save(text) devuelve una promesa.
// draftKey: cada letra se copia al instante en localStorage (sobrevive a recargas o cierres bruscos);
// al abrir, si hay un borrador más nuevo que lo guardado, se recupera y se guarda.
export function autosaveField(textarea, statusEl, save, draftKey) {
  let timer = null, last = textarea.value;
  const setStatus = (t, cls = '') => { if (statusEl) { statusEl.textContent = t; statusEl.className = 'autosave ' + cls; } };
  const putDraft = v => { try { draftKey && localStorage.setItem(draftKey, v); } catch (e) {} };
  const dropDraft = v => { try { if (draftKey && localStorage.getItem(draftKey) === v) localStorage.removeItem(draftKey); } catch (e) {} };
  const run = async () => {
    clearTimeout(timer); timer = null;
    const val = textarea.value;
    if (val === last) return;
    try { await save(val); last = val; dropDraft(val); setStatus('Guardado', 'is-ok'); }
    catch (e) { setStatus('No se ha podido guardar', 'is-err'); toast('Algo ha fallado al guardar la nota. Inténtalo otra vez.', { type: 'error' }); }
  };
  const autosize = () => { textarea.style.height = 'auto'; textarea.style.height = Math.min(320, textarea.scrollHeight + 2) + 'px'; };
  textarea.addEventListener('input', () => { putDraft(textarea.value); setStatus('Guardando…'); autosize(); clearTimeout(timer); timer = setTimeout(run, 600); });
  textarea.addEventListener('blur', run);
  // recuperar un borrador que no llegó a guardarse
  let draft = null;
  try { draft = draftKey ? localStorage.getItem(draftKey) : null; } catch (e) {}
  if (draft != null && draft !== textarea.value) { textarea.value = draft; run(); }
  else if (draft != null) dropDraft(draft);
  requestAnimationFrame(autosize);
  return { flush: run, destroy() { clearTimeout(timer); } };
}

const fmtT = ms => (ms / 1000).toFixed(2).replace('.', ',') + ' s';

export function mountNotes(host, { videoId, player }) {
  let field = null;
  host.innerHTML = `
    <div class="notes__head"><h2 class="t-sm notes__h">Notas</h2><span class="autosave" data-status aria-live="polite"></span></div>
    <label class="visually-hidden" for="note-${videoId}">Notas del vídeo</label>
    <textarea class="input notes__text" id="note-${videoId}" rows="2" placeholder="Apunta lo que veas: qué corregir, qué ha mejorado…"></textarea>
    <button class="btn btn--secondary btn--sm notes__add" data-addframe>${icon('flag')}Nota en este fotograma</button>
    <ul class="notes__list" data-list role="list"></ul>`;
  const ta = host.querySelector('textarea');
  const list = host.querySelector('[data-list]');
  const draw = async () => {
    const all = await notes.byVideo(videoId);
    const frames = all.filter(n => n.kind === 'frame');
    list.innerHTML = frames.map(n => `<li class="note">
        <button class="note__jump" data-jump="${n.t_ms}" aria-label="Ir al fotograma ${n.frame ?? ''}: ${esc(n.text)}">
          <span class="note__when num">F${n.frame ?? '–'} · ${fmtT(n.t_ms)}</span><span class="note__txt">${esc(n.text)}</span></button>
        <button class="ibtn ibtn--sm" data-menu="${n.id}" aria-label="Opciones de la nota">${icon('ellipsis-vertical')}</button></li>`).join('');
    return all;
  };
  draw().then(all => {
    const g = all.find(n => n.kind === 'video');
    ta.value = g?.text || '';
    field = autosaveField(ta, host.querySelector('[data-status]'), text => notes.setGeneral('video', videoId, text), 'note-draft:video:' + videoId);
  });
  host.querySelector('[data-addframe]').onclick = async () => {
    player.pause();
    const t = player.currentTime, frame = player.frame;
    const r = await fieldSheet(`Nota en el fotograma ${frame}`, [{ name: 'text', label: `En ${fmtT(t * 1000)}`, value: '' }],
      { ok: 'Guardar', validate: d => !d.text.trim() ? { text: 'Escribe la nota.' } : null });
    if (!r) return;
    await notes.addAtFrame(videoId, { t_ms: t * 1000, frame, text: r.text.trim() });
    draw(); toast('Nota guardada', { type: 'success' });
  };
  list.addEventListener('click', async e => {
    const j = e.target.closest('[data-jump]');
    if (j) { player.pause(); player.seek(+j.dataset.jump / 1000 + 0.3 / player.fps); return; }
    const m = e.target.closest('[data-menu]');
    if (!m) return;
    const all = await notes.byVideo(videoId);
    const n = all.find(x => x.id === m.dataset.menu);
    const r = await actions('Nota', [{ id: 'edit', label: 'Editar', icon: 'pencil' }, { id: 'del', label: 'Borrar', icon: 'trash-2', danger: true }]);
    if (r === 'edit') {
      const d = await fieldSheet('Editar nota', [{ name: 'text', label: `Fotograma ${n.frame}`, value: n.text }], { validate: d => !d.text.trim() ? { text: 'Escribe la nota.' } : null });
      if (d) { await notes.update(n.id, d.text.trim()); draw(); }
    }
    if (r === 'del') {
      await notes.remove(n.id); draw();
      toast('Nota borrada', { action: 'Deshacer', onAction: async () => { await notes.restore(n); draw(); } });
    }
  });
  return { flush: () => field?.flush(), destroy: () => field?.destroy() };
}

// Notas del deportista (en su biblioteca)
export async function mountAthleteNotes(host, athleteId) {
  const g = await notes.general('athlete', athleteId);
  host.innerHTML = `
    <details class="card athlete-notes">
      <summary><span class="t-sm" style="font-weight:700">${icon('pencil')}Notas del deportista</span><span class="autosave" data-status aria-live="polite"></span></summary>
      <label class="visually-hidden" for="anote-${athleteId}">Notas del deportista</label>
      <textarea class="input notes__text" id="anote-${athleteId}" rows="3" placeholder="Objetivos, puntos fuertes, aspectos a trabajar…"></textarea>
    </details>`;
  const ta = host.querySelector('textarea');
  ta.value = g?.text || '';
  if (g?.text) host.querySelector('details').open = true;
  const f = autosaveField(ta, host.querySelector('[data-status]'), text => notes.setGeneral('athlete', athleteId, text), 'note-draft:athlete:' + athleteId);
  if (ta.value) host.querySelector('details').open = true;
  return f;
}
