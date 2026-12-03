// Reproducir un comentario de voz guardado (vídeo + dibujos + voz, recreados en la app).
import { videos, voiceovers, calibrations, athletes } from '../db.js';
import { Player } from '../player.js';
import { VoiceoverPlayback } from '../voiceover.js';
import { esc, toast, confirmSheet, emptyState, fmtShort, fmtTime } from '../ui.js';
import { icon } from '../icons.js';
import { exportFlow, videoName } from '../actions.js';

export async function renderVoiceover(id) {
  const root = document.getElementById('app');
  root.dataset.theme = 'dark';
  document.documentElement.dataset.theme = 'dark';
  const vo = await voiceovers.get(id);
  const v = vo && await videos.get(vo.video_id);
  const [blob, audio] = vo ? await Promise.all([videos.blob(vo.video_id), voiceovers.audio(id)]) : [];
  if (!vo || !v || !blob || !audio) { root.innerHTML = emptyState('mic', 'No encuentro este comentario', 'Puede que se haya borrado el vídeo o el comentario.', '<a class="btn btn--primary" href="#/">Volver al inicio</a>'); return; }
  const ath = v.athlete_id ? await athletes.get(v.athlete_id) : null;

  root.innerHTML = `
    <header class="header header--dark">
      <a class="ibtn" href="#/v/${v.id}" aria-label="Volver">${icon('chevron-left')}</a>
      <h1 class="t-sm header__title truncate" style="font-weight:700">Comentario · ${esc(videoName(v, ath?.name))}<span class="t-muted" style="font-weight:500"> · ${fmtShort(vo.created_at)}</span></h1>
      <button class="ibtn" data-del aria-label="Borrar comentario">${icon('trash-2')}</button>
    </header>
    <div class="viewer">
      <div class="viewer__stage"><div data-stage></div></div>
      <div class="viewer__side">
        <div class="player">
          <div class="player__row">
            <span class="player__time num" data-cur>0:00,00</span>
            <div class="scrub2"><input type="range" class="range" min="0" max="1000" value="0" aria-label="Posición del comentario" data-range></div>
            <span class="player__time num" style="text-align:right">${fmtTime(vo.duration_ms / 1000)}</span>
          </div>
          <div class="player__row player__row--main" style="justify-content:center">
            <button class="player__play" data-play aria-label="Reproducir comentario">${icon('play')}</button>
          </div>
        </div>
        <div class="pad stack">
          <button class="btn btn--primary btn--block" data-export>${icon('download')}Exportar como vídeo</button>
          <p class="t-xs t-muted" style="margin:0">El vídeo exportado incluye la imagen, los dibujos y tu voz (si el navegador lo permite) para enviarlo por WhatsApp o correo.</p>
        </div>
      </div>
    </div>`;
  const q = s => root.querySelector(s);
  const player = new Player(q('[data-stage]'), { blob, meta: v });
  player.setCalib(await calibrations.get(v.id));
  player.stage.style.pointerEvents = 'none';
  await player.ready.catch(() => {});
  const pb = new VoiceoverPlayback(player, vo, audio);
  const range = q('[data-range]'), cur = q('[data-cur]');
  let dragging = false;
  const paint = () => {
    q('[data-play]').innerHTML = icon(pb.paused ? 'play' : 'pause');
    q('[data-play]').setAttribute('aria-label', pb.paused ? 'Reproducir comentario' : 'Pausar comentario');
  };
  pb.onstate = paint;
  let raf;
  const tick = () => {
    if (!dragging) range.value = Math.round(pb.currentTime / pb.duration * 1000);
    range.style.setProperty('--p', (pb.currentTime / pb.duration * 100) + '%');
    cur.textContent = fmtTime(pb.currentTime);
    raf = requestAnimationFrame(tick);
  };
  tick();
  q('[data-play]').onclick = () => pb.toggle();
  range.oninput = () => { dragging = true; pb.seek(range.value / 1000 * pb.duration); };
  range.onchange = () => { dragging = false; };
  q('[data-export]').onclick = () => { pb.pause(); exportFlow(v, { vo, audioBlob: audio }); };
  q('[data-del]').onclick = async () => {
    if (!await confirmSheet('¿Borrar este comentario?', 'Se borrará la grabación de voz. El vídeo y sus dibujos no se tocan.', { ok: 'Borrar', danger: true })) return;
    await voiceovers.remove(id); toast('Comentario borrado'); location.hash = '#/v/' + v.id;
  };
  return () => { cancelAnimationFrame(raf); pb.destroy(); player.destroy(); };
}
