// S13 Comparar dos vídeos: lado a lado o superpuestos, enlazados con un solo control.
import { videos, athletes, annotations, calibrations, markers } from '../db.js';
import { Player, LinkedGroup, mountControls, PHASES, phaseShort, phaseName } from '../player.js';
import { esc, toast, emptyState, fmtShort } from '../ui.js';
import { icon } from '../icons.js';
import { gridHtml } from './grid.js';
import { videoName } from '../actions.js';

async function loadSide(id) {
  const v = await videos.get(id);
  if (!v) return null;
  const [blob, anns, calib, mks, ath] = await Promise.all([videos.blob(id), annotations.byVideo(id), calibrations.get(id), markers.byVideo(id), v.athlete_id ? athletes.get(v.athlete_id) : null]);
  return { v, blob, anns, calib, mks, ath };
}

export async function renderCompare(aId, bId) {
  const root = document.getElementById('app');
  root.dataset.theme = 'dark';
  document.documentElement.dataset.theme = 'dark';
  const A = await loadSide(aId);
  if (!A || !A.blob) { root.innerHTML = emptyState('film', 'No encuentro el vídeo', 'Puede que se haya borrado.', '<a class="btn btn--primary" href="#/">Volver al inicio</a>'); return; }

  // ---- Elegir el segundo vídeo ----
  if (!bId) {
    const same = A.v.athlete_id ? await videos.list({ athleteId: A.v.athlete_id }) : [];
    const models = await videos.list({ reference: true });
    const seen = new Set([aId]);
    const pick = list => list.filter(x => !seen.has(x.id) && seen.add(x.id));
    const s1 = pick(same), s2 = pick(models);
    root.innerHTML = `
      <header class="header header--dark">
        <a class="ibtn" href="#/v/${aId}" aria-label="Volver">${icon('chevron-left')}</a>
        <h1 class="t-lg header__title">Elige el segundo vídeo</h1>
      </header>
      <main class="content">
        ${s1.length ? `<h2 class="pad t-sm t-muted" style="margin:0;padding-bottom:0">${esc(A.ath?.name || 'Mismo deportista')}</h2>${gridHtml(s1)}` : ''}
        ${s2.length ? `<h2 class="pad t-sm t-muted" style="margin:0;padding-bottom:0">Modelos</h2>${gridHtml(s2)}` : ''}
        ${!s1.length && !s2.length ? emptyState('columns-2', 'No hay otro vídeo con el que comparar', 'Importa otro vídeo de este deportista o guarda un modelo.') : ''}
      </main>`;
    root.querySelectorAll('[data-vid]').forEach(b => b.onclick = () => location.replace(`#/c/${aId}/${b.dataset.vid}`));
    return;
  }
  const B = await loadSide(bId);
  if (!B || !B.blob) { root.innerHTML = emptyState('film', 'No encuentro el segundo vídeo', 'Puede que se haya borrado.', `<a class="btn btn--primary" href="#/c/${aId}">Elegir otro</a>`); return; }

  let layout = 'side', opacity = 0.5, active = 'a', group = null, controls = null;

  root.innerHTML = `
    <header class="header header--dark">
      <a class="ibtn" href="#/v/${aId}" aria-label="Volver">${icon('chevron-left')}</a>
      <h1 class="t-lg header__title">Comparar</h1>
      <button class="ibtn" data-swap aria-label="Intercambiar los vídeos">${icon('arrow-left-right')}</button>
      <a class="ibtn" href="#/c/${aId}" aria-label="Cambiar el segundo vídeo">${icon('folder-input')}</a>
    </header>
    <div class="pad pad--tight cmp-top">
      <div class="seg" role="radiogroup" aria-label="Vista">
        <button role="radio" data-layout="side" aria-checked="true">Lado a lado</button>
        <button role="radio" data-layout="overlay" aria-checked="false">Superpuesto</button>
      </div>
      <button class="btn btn--secondary btn--sm" data-link aria-pressed="false">${icon('link-2')}Enlazar</button>
    </div>
    <div class="cmp is-side" data-cmp>
      <div class="cmp__pane is-active" data-pane="a"><div data-stage-a></div><span class="compare__label">A · ${esc(videoName(A.v, A.ath?.name))} · ${fmtShort(A.v.recorded_at)}</span></div>
      <div class="cmp__pane" data-pane="b"><div data-stage-b></div><span class="compare__label">B · ${esc(videoName(B.v, B.ath?.name))} · ${fmtShort(B.v.recorded_at)}</span></div>
    </div>
    <div class="cmp-opacity" data-opacity hidden>
      <label for="op" class="t-sm" style="font-weight:700">Transparencia de B</label>
      <input id="op" type="range" class="range" min="0" max="100" value="50">
    </div>
    <p class="pad t-xs t-muted cmp-help" data-help style="margin:0"></p>
    <div class="pad pad--tight cmp-align" data-align></div>
    <div data-controls></div>`;
  const q = s => root.querySelector(s);

  const pa = new Player(q('[data-stage-a]'), { blob: A.blob, meta: A.v });
  const pb = new Player(q('[data-stage-b]'), { blob: B.blob, meta: B.v });
  pa.setAnnotations(A.anns); pa.setCalib(A.calib); pa.setMarkers(A.mks);
  pb.setAnnotations(B.anns); pb.setCalib(B.calib); pb.setMarkers(B.mks);
  await Promise.allSettled([pa.ready, pb.ready]);

  const help = q('[data-help]');
  const bind = () => {
    controls?.destroy();
    const target = group || (active === 'a' ? pa : pb);
    controls = mountControls(q('[data-controls]'), target, { linked: !!group });
    help.textContent = group
      ? 'Enlazados: los dos vídeos avanzan juntos.'
      : `Controlas el vídeo ${active.toUpperCase()}. Toca el otro para moverlo. Lleva los dos al mismo momento y toca Enlazar.`;
    root.querySelectorAll('[data-pane]').forEach(p => p.classList.toggle('is-active', !group && p.dataset.pane === active));
    q('[data-cmp]').classList.toggle('is-linked', !!group);
    const lb = q('[data-link]');
    lb.setAttribute('aria-pressed', String(!!group));
    lb.innerHTML = group ? `${icon('unlink-2')}Desenlazar` : `${icon('link-2')}Enlazar`;
    lb.classList.toggle('is-on', !!group);
  };
  const link = offset => {
    group?.destroy();
    pa.pause(); pb.pause();
    group = new LinkedGroup(pa, pb, offset ?? (pb.currentTime - pa.currentTime));
    group.seek(pa.currentTime);
    bind();
  };
  const unlink = () => { group?.destroy(); group = null; bind(); };

  root.querySelectorAll('[data-pane]').forEach(p => p.addEventListener('pointerdown', () => {
    if (group || active === p.dataset.pane) return;
    active = p.dataset.pane; bind();
  }));
  q('[data-link]').onclick = () => group ? unlink() : link();
  q('[data-swap]').onclick = () => location.replace(`#/c/${bId}/${aId}`);
  root.querySelectorAll('[data-layout]').forEach(b => b.onclick = () => {
    layout = b.dataset.layout;
    root.querySelectorAll('[data-layout]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
    const c = q('[data-cmp]');
    c.classList.toggle('is-side', layout === 'side'); c.classList.toggle('is-overlay', layout === 'overlay');
    q('[data-opacity]').hidden = layout !== 'overlay';
    q('[data-pane="b"]').style.opacity = layout === 'overlay' ? opacity : '';
    pa.redraw(); pb.redraw();
  });
  q('#op').oninput = e => { opacity = e.target.value / 100; q('[data-pane="b"]').style.opacity = opacity; };

  // Alinear por marca de fase
  const common = PHASES.filter(p => A.mks.some(m => m.phase === p.id) && B.mks.some(m => m.phase === p.id));
  q('[data-align]').innerHTML = common.length
    ? `<span class="t-sm t-muted">Alinear por marca:</span> ` + common.map(p => `<button class="phase phase--lg" data-ph="${p.id}" aria-label="Alinear por ${esc(phaseName(p.id))}">${phaseShort(p.id)}</button>`).join(' ')
    : `<span class="t-xs t-muted">Consejo: marca el hack o la liberación en los dos vídeos (menú ⋮ del reproductor) y podrás alinearlos con un toque.</span>`;
  q('[data-align]').onclick = e => {
    const b = e.target.closest('[data-ph]'); if (!b) return;
    const ma = A.mks.find(m => m.phase === b.dataset.ph), mb = B.mks.find(m => m.phase === b.dataset.ph);
    const off = (mb.t_ms - ma.t_ms) / 1000;
    pa.seek(ma.t_ms / 1000 + 0.3 / pa.fps);
    link(off);
    toast(`Alineados por ${phaseName(b.dataset.ph).toLowerCase()}`, { type: 'success' });
  };

  bind();
  return () => { controls?.destroy(); group?.destroy(); pa.destroy(); pb.destroy(); };
}
