// Rejilla de vídeos agrupada por día, con selección múltiple. La usan deportista, modelos y papelera.
import { esc, fmtDay, fmtDur, fmtShort } from '../ui.js';
import { icon } from '../icons.js';

const thumbUrls = new Map();
export function thumbUrl(v) {
  if (!v.thumb) return '';
  if (!thumbUrls.has(v.id)) thumbUrls.set(v.id, URL.createObjectURL(v.thumb));
  return thumbUrls.get(v.id);
}

export function gridHtml(list, { selected = new Set(), selecting = false, trashed = false } = {}) {
  let html = '', day = '';
  let open = false;
  for (const v of list) {
    const d = (v.recorded_at || '').slice(0, 10);
    if (d !== day) {
      if (open) html += '</div>';
      day = d;
      html += `<h2 class="section-date">${esc(fmtDay(v.recorded_at))}</h2><div class="grid">`;
      open = true;
    }
    const sel = selected.has(v.id);
    const label = `${v.title || 'Vídeo'}, ${fmtDur(v.duration_ms)}${v.fps > 30 ? `, ${v.fps} fps` : ''}, ${fmtShort(v.recorded_at)}${sel ? ', seleccionado' : ''}`;
    html += `<button class="thumb ${sel ? 'is-selected' : ''} ${trashed ? 'is-trashed' : ''}" data-vid="${v.id}" ${selecting ? `role="checkbox" aria-checked="${sel}"` : ''} aria-label="${esc(label)}">
      ${v.thumb ? `<img src="${thumbUrl(v)}" alt="">` : `<span class="thumb__ph">${icon('film')}</span>`}
      ${v.is_reference ? '<span class="thumb__ribbon">Modelo</span>' : ''}
      ${v.source === 'export' ? `<span class="thumb__badge">${icon('share-2')}</span>` : ''}
      ${v.fps > 30 ? `<span class="thumb__fps">${v.fps} fps</span>` : ''}
      <span class="thumb__dur">${fmtDur(v.duration_ms)}</span>
      ${v.title ? `<span class="thumb__title">${esc(v.title)}</span>` : ''}
    </button>`;
  }
  if (open) html += '</div>';
  return html;
}
