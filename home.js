// S01 Inicio: deportistas y modelos.
import { athletes, videos, storageInfo } from './db.js';
import { esc, initials, fmtShort, emptyState, fieldSheet, toast } from './ui.js';
import { icon } from './icons.js';
import { gridHtml } from './grid.js';
import { importVideos } from './actions.js';
import { backupStatus } from './backup.js';
import { matchesBody, newMatch } from './pantalla-partido.js';
import { STATS_URL } from './acceso.js';

export async function athleteForm(a = {}) {
  return fieldSheet(a.id ? 'Editar deportista' : 'Nuevo deportista', [
    { name: 'name', label: 'Nombre y apellidos', value: a.name || '' },
    { name: 'category', label: 'Categoría o equipo (opcional)', value: a.category || '', hint: 'Por ejemplo: Sub-21, Masculino, Dobles mixto' },
    { name: 'handedness', label: 'Mano con la que lanza', type: 'select', value: a.handedness || 'right', options: [{ value: 'right', label: 'Diestro' }, { value: 'left', label: 'Zurdo' }] }
  ], { ok: a.id ? 'Guardar' : 'Añadir', validate: d => !d.name.trim() ? { name: 'Escribe el nombre.' } : null });
}

export async function renderHome(tab) {
  const root = document.getElementById('app');
  const draw = async () => {
    const [list, allVideos, st, bk] = await Promise.all([athletes.list(), videos.list(), storageInfo(), backupStatus()]);
    const byAth = {};
    allVideos.forEach(v => { if (v.athlete_id) (byAth[v.athlete_id] ||= []).push(v); });
    const models = allVideos.filter(v => v.is_reference);
    const warn = st.quota && st.usage / st.quota > 0.8;
    const bio = tab === 'athletes' || tab === 'models';
    let body;
    if (tab === 'athletes') {
      body = list.length ? `<ul class="list" role="list">${list.map(a => {
        const vs = byAth[a.id] || [];
        const last = vs[0]?.recorded_at;
        return `<li><a class="row ${a.archived ? 'is-archived' : ''}" href="#/d/${a.id}">
          <span class="avatar" aria-hidden="true">${esc(initials(a.name))}</span>
          <span class="row__body"><span class="row__name">${esc(a.name)}</span>${a.archived ? ' <span class="tag">Archivado</span>' : ''}<br>
          <span class="t-sm t-muted">${vs.length === 1 ? '1 vídeo' : vs.length + ' vídeos'}${last ? ' · último: ' + fmtShort(last) : ''}${a.category ? ' · ' + esc(a.category) : ''}</span></span>
          ${icon('chevron-right', 't-muted')}</a></li>`;
      }).join('')}</ul>
      <div class="pad"><button class="btn btn--primary btn--block" data-add>${icon('user-plus')}Añadir deportista</button></div>`
        : emptyState('users', 'Aún no hay deportistas', 'Añade a tu primer deportista para empezar a analizar.', `<button class="btn btn--primary" data-add>${icon('user-plus')}Añadir deportista</button>`);
    } else if (tab === 'matches' || tab === 'stone') {
      body = await matchesBody(tab === 'stone' ? 'piedra' : 'partido');
    } else {
      body = models.length ? `<div class="pad row-actions"><button class="btn btn--primary" data-import>${icon('upload')}Importar modelo</button></div>${gridHtml(models)}`
        : emptyState('star', 'Tu biblioteca de modelos', 'Guarda aquí las salidas de referencia para compararlas con tus deportistas.', `<button class="btn btn--primary" data-import>${icon('upload')}Importar modelo</button>`);
    }
    root.innerHTML = `
      <header class="header">
        <img class="brand__icon" src="icon-v2-192.png" alt=""><h1 class="t-display header__title brand"><span class="brand__lab">Lab</span> Curling</h1>
        <a class="ibtn ibtn--stats" href="${STATS_URL}" aria-label="Ir a Stats Curling" title="Stats Curling">${icon('chart-column')}</a>
        <a class="ibtn" href="#/papelera" aria-label="Papelera">${icon('trash-2')}</a>
        <a class="ibtn" href="#/ajustes" aria-label="Ajustes">${icon('settings')}</a>
      </header>
      <nav class="sections" aria-label="Secciones">
        <a href="#/" aria-current="${bio ? 'page' : 'false'}">${icon('person-standing')}<span>Biomecánica</span></a>
        <a href="#/piedra" aria-current="${tab === 'stone' ? 'page' : 'false'}">${icon('circle')}<span>Piedra y barrido</span></a>
        <a href="#/partidos" aria-current="${tab === 'matches' ? 'page' : 'false'}">${icon('flag')}<span>Partido</span></a>
      </nav>
      <p class="t-xs t-muted section-lead">${{ athletes: 'Entrenamiento · técnica de la salida: hack, deslizamiento y liberación.', models: 'Entrenamiento · técnica de la salida: hack, deslizamiento y liberación.', stone: 'Entrenamiento · cámara en el hack contrario: distancia a la línea central, hog a hog, fuerza, vueltas y barrido.', matches: 'Partido · tiro completo: fuerza, barrido y escobas, enlazado con Stats Curling.' }[tab]}</p>
      ${bio ? `<div class="pad pad--tight">
        <div class="seg" role="tablist" aria-label="Biomecánica">
          <a role="tab" href="#/" aria-selected="${tab === 'athletes'}">Deportistas</a>
          <a role="tab" href="#/modelos" aria-selected="${tab === 'models'}">Modelos</a>
        </div>
      </div>` : ''}
      ${warn ? `<div class="banner" role="status">${icon('hard-drive')}Te queda poco espacio en el móvil. Revisa los vídeos más pesados.</div>` : ''}
      ${bk.due ? `<a class="banner banner--link" href="#/ajustes">${icon('save')}<span>${bk.last ? `Tu última copia de seguridad es de hace ${bk.days} días.` : 'Aún no has hecho ninguna copia de seguridad.'} Hazla ahora</span>${icon('chevron-right')}</a>` : ''}
      <main class="content">${body}</main>
`;
    root.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
      const r = await athleteForm();
      if (!r) return;
      const a = await athletes.save(r);
      toast('Deportista añadido', { type: 'success' });
      location.hash = '#/d/' + a.id;
    });
    root.querySelectorAll('[data-import]').forEach(b => b.onclick = async () => { if (await importVideos({ is_reference: true })) draw(); });
    root.querySelectorAll('[data-newmatch]').forEach(b => b.onclick = async () => { const m = await newMatch(tab === 'stone' ? 'piedra' : 'partido'); if (m) location.hash = '#/p/' + m.id; });
    root.querySelectorAll('[data-vid]').forEach(b => b.onclick = () => { location.hash = '#/v/' + b.dataset.vid; });
  };
  await draw();
}
