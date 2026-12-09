// Modo en directo: grabar los lanzamientos desde la propia app con la cámara trasera.
// Encima de la imagen se dibujan las líneas de la calibración de la sesión, para colocar la cámara
// exactamente igual que el día de la calibración. Cada grabación entra en la sesión como un vídeo más.
import { videos } from './db.js';
import { drawPista } from './piedra.js';
import { contentRect } from './draw.js';
import { icon } from './icons.js';
import { esc, toast, confirmSheet } from './ui.js';

const FPS_STEPS = [24, 25, 30, 50, 60, 120, 240];
const QUALITY = {
  '4k30': { label: '4K · 30 fps (recomendado)', w: 3840, h: 2160, fps: 30, bps: 24e6 },
  '4k60': { label: '4K · 60 fps', w: 3840, h: 2160, fps: 60, bps: 36e6 },
  '1080p30': { label: '1080p · 30 fps (ocupa menos)', w: 1920, h: 1080, fps: 30, bps: 10e6 },
  '1080p60': { label: '1080p · 60 fps', w: 1920, h: 1080, fps: 60, bps: 14e6 }
};
const QKEY = 'labCurling.directo.calidad';
// MP4 primero (se mueve mejor fotograma a fotograma); WebM si el navegador no graba MP4
const MIMES = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
export const liveSupported = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const pickMime = () => MIMES.find(m => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
const mmss = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/**
 * Abre la cámara a pantalla completa. Devuelve una promesa con los ids de los vídeos grabados (al pulsar «Terminar»).
 * cal: calibración de la sesión (o null), title: nombre de la sesión, first: número del primer vídeo nuevo.
 */
export function liveRecord({ cal = null, title = 'Sesión', first = 1, onSaved } = {}) {
  return new Promise(resolve => {
    const saved = [];
    let stream = null, rec = null, chunks = [], t0 = 0, timer = null, wake = null, lines = !!cal, closing = false, thumb = null;
    let quality = (() => { try { return localStorage.getItem(QKEY) || '4k30'; } catch (e) { return '4k30'; } })();
    if (!QUALITY[quality]) quality = '4k30';
    const prevFocus = document.activeElement;
    const el = document.createElement('div');
    el.className = 'live';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Grabar en directo');
    el.innerHTML = `
      <div class="live__stage" data-stage>
        <video class="live__video" data-v muted playsinline autoplay aria-label="Imagen de la cámara"></video>
        <canvas class="live__overlay" data-cv aria-hidden="true"></canvas>
        <div class="live__msg" data-msg role="status">Abriendo la cámara…</div>
        <span class="live__rec" data-recbadge hidden><span class="live__dot"></span><span data-time>0:00</span></span>
      </div>
      <div class="live__bar">
        <button class="btn btn--secondary btn--sm" data-close>${icon('chevron-left')}Terminar</button>
        <span class="live__info t-xs" data-info></span>
        <span class="live__count t-xs" data-count>${esc(title)}</span>
      </div>
      <div class="live__ctrl">
        <div class="live__opts">
          <label class="live__opt"><span class="t-xs">Calidad</span><select class="input" data-q>${Object.entries(QUALITY).map(([k, q]) => `<option value="${k}" ${k === quality ? 'selected' : ''}>${q.label}</option>`).join('')}</select></label>
          <label class="live__opt" data-zoomwrap hidden><span class="t-xs">Zoom de la cámara <b data-zv>1×</b></span><input type="range" data-zoom aria-label="Zoom de la cámara"></label>
          ${cal ? `<button class="btn btn--sm is-active" data-lines aria-pressed="true">${icon('circle')}Líneas de la calibración</button>` : ''}
        </div>
        <button class="live__shutter" data-shutter aria-label="Empezar a grabar" disabled><span></span></button>
        <p class="t-xs live__hint" data-hint>${cal ? 'Mueve el móvil hasta que las líneas de colores caigan sobre las de la pista. Luego graba cada lanzamiento desde antes de soltar la piedra hasta que se pare.' : 'Coloca el móvil en el hack contrario, en horizontal y sobre la línea central (la línea discontinua). Graba cada lanzamiento desde antes de soltar la piedra hasta que se pare.'}</p>
      </div>`;
    document.body.appendChild(el);
    document.body.classList.add('has-live');
    const q = s => el.querySelector(s);
    const v = q('[data-v]'), cv = q('[data-cv]'), msg = t => { const m = q('[data-msg]'); m.textContent = t || ''; m.hidden = !t; };
    const shutter = q('[data-shutter]');

    // ---------- capa con las líneas ----------
    const draw = () => {
      const b = q('[data-stage]').getBoundingClientRect(), d = devicePixelRatio || 1;
      if (cv.width !== Math.round(b.width * d) || cv.height !== Math.round(b.height * d)) { cv.width = Math.round(b.width * d); cv.height = Math.round(b.height * d); }
      const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, b.width, b.height);
      if (!v.videoWidth) return;
      const r = contentRect(b.width, b.height, v.videoWidth, v.videoHeight);
      if (cal && lines) drawPista(c, { rect: r, vw: v.videoWidth, vh: v.videoHeight }, cal);
      else if (!cal) {   // guía: línea central vertical y tercios
        c.save(); c.strokeStyle = 'rgba(255,214,24,.85)'; c.setLineDash([8, 6]); c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(r.x + r.w / 2, r.y); c.lineTo(r.x + r.w / 2, r.y + r.h); c.stroke();
        c.strokeStyle = 'rgba(255,255,255,.3)'; c.setLineDash([]);
        for (const f of [1 / 3, 2 / 3]) { c.beginPath(); c.moveTo(r.x, r.y + f * r.h); c.lineTo(r.x + r.w, r.y + f * r.h); c.stroke(); }
        c.restore();
      }
    };
    const ro = new ResizeObserver(draw); ro.observe(q('[data-stage]'));

    // ---------- cámara ----------
    const info = () => {
      const s = stream?.getVideoTracks()[0]?.getSettings?.() || {}, w = s.width || v.videoWidth, h = s.height || v.videoHeight;
      const fps = s.frameRate ? Math.round(s.frameRate) : null;
      const label = h >= 2000 || w >= 3600 ? '4K' : h >= 1000 || w >= 1900 ? '1080p' : `${w}×${h}`;
      q('[data-info]').textContent = w ? `${label}${fps ? ' · ' + fps + ' fps' : ''}` : '';
      const warn = [];
      if (h > w) warn.push('El móvil está en vertical: gíralo y graba en horizontal.');
      if (cal && w && Math.abs(w / h - cal.aspect) > 0.02) warn.push('La cámara tiene otro formato que el de la calibración: las líneas no coincidirán. Cambia la calidad o calibra de nuevo con el primer vídeo.');
      msg(warn.join(' '));
      draw();
    };
    const open = async () => {
      stop(); shutter.disabled = true; msg('Abriendo la cámara…');
      const Q = QUALITY[quality];
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: Q.w }, height: { ideal: Q.h }, frameRate: { ideal: Q.fps } } });
      } catch (e) {
        console.warn(e);
        msg(e.name === 'NotAllowedError' ? 'No hay permiso para usar la cámara. Actívalo en los ajustes del navegador para esta web.' : 'No puedo abrir la cámara de este dispositivo.');
        return;
      }
      if (closing) { stop(); return; }
      v.srcObject = stream;
      await v.play().catch(() => {});
      await new Promise(r => { if (v.videoWidth) r(); else v.addEventListener('loadedmetadata', r, { once: true }); });
      info();
      // zoom de la cámara, si el móvil lo permite (acerca de verdad el fondo de la pista)
      const tr = stream.getVideoTracks()[0], cap = tr.getCapabilities?.() || {};
      if (cap.zoom && cap.zoom.max > cap.zoom.min) {
        const z = q('[data-zoom]'), zs = tr.getSettings().zoom || cap.zoom.min;
        z.min = cap.zoom.min; z.max = Math.min(cap.zoom.max, 10); z.step = cap.zoom.step || 0.1; z.value = zs;
        q('[data-zv]').textContent = `${(+zs).toFixed(1).replace('.', ',')}×`;
        q('[data-zoomwrap]').hidden = false;
        z.oninput = () => { tr.applyConstraints({ advanced: [{ zoom: +z.value }] }).catch(() => {}); q('[data-zv]').textContent = `${(+z.value).toFixed(1).replace('.', ',')}×`; };
      }
      shutter.disabled = false;
      try { wake = await navigator.wakeLock?.request('screen'); } catch (e) { /* la pantalla podría apagarse */ }
    };
    function stop() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; }

    // ---------- grabar ----------
    const grabThumb = () => new Promise(r => {
      try { const w = 320, h = Math.round(320 * v.videoHeight / v.videoWidth), c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(v, 0, 0, w, h); c.toBlob(r, 'image/jpeg', 0.7); } catch (e) { r(null); }
    });
    const start = async () => {
      if (!stream || rec) return;
      const mime = pickMime(), Q = QUALITY[quality];
      try { rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: Q.bps }); } catch (e) { rec = new MediaRecorder(stream); }
      chunks = [];
      rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
      rec.onstop = save;
      thumb = await grabThumb();
      rec.start(1000); t0 = performance.now();
      shutter.classList.add('is-rec'); shutter.setAttribute('aria-label', 'Parar la grabación');
      q('[data-recbadge]').hidden = false; q('[data-q]').disabled = true;
      timer = setInterval(() => { q('[data-time]').textContent = mmss(performance.now() - t0); }, 250);
    };
    const halt = () => { if (rec && rec.state !== 'inactive') rec.stop(); };
    async function save() {
      const r = rec; rec = null; clearInterval(timer);
      shutter.classList.remove('is-rec'); shutter.setAttribute('aria-label', 'Empezar a grabar');
      q('[data-recbadge]').hidden = true; q('[data-q]').disabled = false; q('[data-time]').textContent = '0:00';
      const dur = Math.round(performance.now() - t0);
      if (!chunks.length || dur < 500) { toast('Grabación demasiado corta: no se guarda.'); return finishIfClosing(); }
      const type = (r?.mimeType || chunks[0].type || 'video/webm').split(';')[0];
      const blob = new Blob(chunks, { type }); chunks = [];
      const s = stream?.getVideoTracks()[0]?.getSettings?.() || {}, fpsRaw = s.frameRate || QUALITY[quality].fps;
      const fps = FPS_STEPS.reduce((a, b) => (Math.abs(b - fpsRaw) < Math.abs(a - fpsRaw) ? b : a), 30);
      const n = first + saved.length;
      try {
        const vrec = await videos.create({ kind: 'partido', title: `${title} · directo ${n}`, fps, duration_ms: dur, width: s.width || v.videoWidth, height: s.height || v.videoHeight, thumb, size: blob.size, source: 'recorded', mime: type }, blob);
        saved.push(vrec.id);
        q('[data-count]').textContent = `${saved.length} ${saved.length === 1 ? 'vídeo grabado' : 'vídeos grabados'}`;
        toast(`Vídeo ${n} guardado en la sesión (${mmss(dur)})`, { type: 'success' });
        onSaved?.(vrec.id);
      } catch (e) {
        console.error(e);
        toast(e.name === 'QuotaExceededError' ? 'No hay espacio para guardar más vídeos. Libera espacio o baja la calidad.' : 'No he podido guardar el vídeo.', { type: 'error', ms: 7000 });
      }
      finishIfClosing();
    }
    shutter.onclick = () => (rec ? halt() : start());
    q('[data-q]').onchange = e => { quality = e.target.value; try { localStorage.setItem(QKEY, quality); } catch (er) { /* sin almacenamiento */ } open(); };
    const lb = q('[data-lines]'); if (lb) lb.onclick = () => { lines = !lines; lb.classList.toggle('is-active', lines); lb.setAttribute('aria-pressed', String(lines)); draw(); };

    // ---------- cerrar ----------
    function finishIfClosing() { if (closing && !rec) done(); }
    function done() {
      ro.disconnect(); stop(); wake?.release?.().catch?.(() => {}); document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVis);
      el.remove(); document.body.classList.remove('has-live'); prevFocus?.focus?.(); resolve(saved);
    }
    const close = async () => {
      if (rec && !(await confirmSheet('¿Parar y terminar?', 'Se para la grabación y se guarda lo grabado hasta ahora.', { ok: 'Parar y terminar' }))) return;
      closing = true; if (rec) halt(); else done();
    };
    q('[data-close]').onclick = close;
    const onKey = e => { if (e.key === 'Escape' && !document.querySelector('.sheet-backdrop')) close(); if (e.key === ' ' && e.target === document.body) { e.preventDefault(); shutter.click(); } };
    document.addEventListener('keydown', onKey);
    // si la app pasa a segundo plano, se para y se guarda (el navegador cortaría la cámara)
    const onVis = () => { if (document.hidden && rec) halt(); else if (!document.hidden && !stream && !closing) open(); };
    document.addEventListener('visibilitychange', onVis);
    open();
    q('[data-close]').focus();
  });
}
