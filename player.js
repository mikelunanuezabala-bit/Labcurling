// Reproductor con avance fotograma a fotograma, capa de dibujo y controles reutilizables
// (un vídeo, o dos vídeos enlazados en comparar).
import { contentRect, renderAll } from './draw.js';
import { icon } from './icons.js';
import { fmtTime, esc } from './ui.js';
import { makeVideoEl } from './media.js';

export const RATES = [1, 0.5, 0.25, 0.125, 2];
export const rateLabel = r => ({ 1: '1×', 0.5: '½×', 0.25: '¼×', 0.125: '⅛×', 2: '2×' }[r] || r + '×');
const rateSpoken = r => ({ 1: 'normal', 0.5: 'la mitad', 0.25: 'un cuarto', 0.125: 'un octavo', 2: 'doble' }[r]);

class Emitter {
  constructor() { this._h = {}; }
  on(ev, fn) { (this._h[ev] ||= []).push(fn); return () => this.off(ev, fn); }
  off(ev, fn) { this._h[ev] = (this._h[ev] || []).filter(f => f !== fn); }
  emit(ev, ...a) { (this._h[ev] || []).forEach(f => f(...a)); }
}

export class Player extends Emitter {
  constructor(host, { blob, meta }) {
    super();
    this.meta = meta;
    this.fps = meta.fps || 30;
    this.anns = []; this.temp = []; this.draft = null; this.calib = null; this.markers = []; this.view = null;
    this.loop = false; this._dirty = true;
    this.overlays = [];   // capas extra (esqueleto de la IA): fn(ctx, o, t)
    this.url = URL.createObjectURL(blob);
    host.innerHTML = '';
    this.stage = document.createElement('div');
    this.stage.className = 'stage stage--live';
    this.video = makeVideoEl(this.url);
    this.video.setAttribute('aria-label', 'Vídeo');
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'overlay';
    this.canvas.style.pointerEvents = 'none';
    this.stage.append(this.video, this.canvas);
    host.appendChild(this.stage);
    this.ready = new Promise((res, rej) => {
      this.video.addEventListener('loadedmetadata', () => {
        if (this.video.videoWidth) this.stage.style.setProperty('--ar', `${this.video.videoWidth} / ${this.video.videoHeight}`);
        this._resize(); res();
      }, { once: true });
      this.video.addEventListener('error', () => rej(new Error('No se puede reproducir este vídeo.')), { once: true });
    });
    ['play', 'pause', 'seeked', 'ratechange'].forEach(ev => this.video.addEventListener(ev, () => { this._dirty = true; this.emit('state'); }));
    this.video.addEventListener('ended', () => { if (this.loop) { this.video.currentTime = 0; this.video.play(); } else this.emit('state'); });
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.stage);
    this._scrubSetup();
    const tick = () => {
      if (this._dead) return;
      // se limpia antes de dibujar: si alguien pide otro repintado durante 'time' (p. ej. el zoom virtual), no se pierde
      if (this._dirty || !this.video.paused) { this._dirty = false; this._draw(); this.emit('time', this.currentTime); }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }
  get duration() { return isFinite(this.video.duration) ? this.video.duration : (this.meta.duration_ms || 0) / 1000; }
  get currentTime() { return this.video.currentTime; }
  get paused() { return this.video.paused; }
  get rate() { return this.video.playbackRate; }
  get frame() { return Math.floor(this.video.currentTime * this.fps + 1e-3); }
  get vw() { return this.video.videoWidth || this.meta.width || 16; }
  get vh() { return this.video.videoHeight || this.meta.height || 9; }
  // Rectángulo del vídeo en pantalla. Con zoom virtual (setView) es más grande que el escenario y está desplazado.
  rect() {
    const b = this.stage.getBoundingClientRect(), base = contentRect(b.width, b.height, this.vw, this.vh), V = this.view;
    if (!V || !(V.z > 1.001)) return base;
    const w = base.w * V.z, h = base.h * V.z;
    const x = Math.min(base.x, Math.max(base.x + base.w - w, b.width / 2 - V.cx * w));
    const y = Math.min(base.y, Math.max(base.y + base.h - h, b.height / 2 - V.cy * h));
    return { x, y, w, h, base };
  }
  // Zoom virtual: v = { cx, cy (centro, 0–1 del vídeo), z (aumento ≥ 1) } o null para ver el vídeo entero.
  setView(v) {
    const same = (a, b) => (!a && !b) || (a && b && Math.abs(a.cx - b.cx) < 1e-4 && Math.abs(a.cy - b.cy) < 1e-4 && Math.abs(a.z - b.z) < 1e-3);
    if (same(this.view, v)) return;
    this.view = v && v.z > 1.001 ? { ...v } : null;
    this._applyView(); this._dirty = true;
  }
  _applyView() {
    const r = this.rect();
    if (!r.base) { this.video.style.transform = ''; return; }
    const z = r.w / r.base.w;
    this.video.style.transformOrigin = '0 0';
    this.video.style.transform = `translate(${r.x - z * r.base.x}px, ${r.y - z * r.base.y}px) scale(${z})`;
  }

  play() { if (this.currentTime >= this.duration - 0.01) this.video.currentTime = 0; const p = this.video.play(); this._act('play'); return p?.catch?.(() => {}); }
  pause() { this.video.pause(); this._act('pause'); }
  toggle() { this.paused ? this.play() : this.pause(); }
  seek(t, { silent = false } = {}) {
    const d = this.duration;
    this.video.currentTime = Math.max(0, Math.min(d ? d - 0.0005 : t, t));
    this._dirty = true;
    if (!silent) this._act('seek');
  }
  step(n) {
    if (!this.paused) this.pause();
    const f = this.frame + n;
    this.seek((f + 0.3) / this.fps);
  }
  setRate(r) { this.video.playbackRate = r; this._act('rate'); this.emit('state'); }
  setLoop(on) { this.loop = on; this.emit('state'); }
  setAnnotations(list) { this.anns = list; this._dirty = true; }
  setTemp(list) { this.temp = list; this._dirty = true; }
  setDraft(a) { this.draft = a; this._dirty = true; }
  setCalib(c) { this.calib = c; this._dirty = true; }
  setMarkers(m) { this.markers = m; this.emit('markers'); }
  redraw() { this._dirty = true; }
  seeked() { return new Promise(r => { if (!this.video.seeking) return r(); this.video.addEventListener('seeked', () => r(), { once: true }); }); }

  _act(type) { this.emit('action', { type, vt: this.currentTime, rate: this.rate }); }
  _resize() {
    const b = this.stage.getBoundingClientRect(), d = devicePixelRatio || 1;
    this.canvas.width = Math.round(b.width * d); this.canvas.height = Math.round(b.height * d);
    if (this.view) this._applyView();
    this._dirty = true;
  }
  _draw() {
    const ctx = this.canvas.getContext('2d'), d = devicePixelRatio || 1;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const o = { rect: this.rect(), vw: this.vw, vh: this.vh, calib: this.calib };
    for (const f of this.overlays) f(ctx, o, this.currentTime);
    renderAll(ctx, this.anns, o);
    renderAll(ctx, this.temp, o);
    if (this.draft) renderAll(ctx, [this.draft], o);
  }
  // Deslizar el dedo sobre el vídeo (sin herramienta de dibujo) = avance fino fotograma a fotograma.
  _scrubSetup() {
    let x0 = null, f0 = 0;
    this.stage.addEventListener('pointerdown', e => {
      if (e.target === this.canvas) return;
      x0 = e.clientX; f0 = this.frame; this._moved = false;
    });
    this.stage.addEventListener('pointermove', e => {
      if (x0 == null) return;
      const df = Math.round((e.clientX - x0) / 8);
      if (Math.abs(e.clientX - x0) > 6) this._moved = true;
      if (this._moved) { if (!this.paused) this.pause(); this.seek((f0 + df + 0.3) / this.fps); }
    });
    const end = () => { x0 = null; };
    this.stage.addEventListener('pointerup', end);
    this.stage.addEventListener('pointercancel', end);
    this.stage.addEventListener('dblclick', () => this.toggle());
  }
  destroy() {
    this._dead = true; cancelAnimationFrame(this._raf); this._ro.disconnect();
    this.video.pause(); this.video.removeAttribute('src'); this.video.load();
    URL.revokeObjectURL(this.url);
  }
}

// Dos vídeos con un solo control. offset = tiempo de B menos tiempo de A en el momento de enlazar.
export class LinkedGroup extends Emitter {
  constructor(a, b, offset) {
    super();
    this.a = a; this.b = b; this.offset = offset; this.loop = false;
    this.fps = a.fps;
    this._offs = [a.on('time', () => { this._sync(); this.emit('time', a.currentTime); }), a.on('state', () => this.emit('state'))];
    a.video.addEventListener('ended', this._onEnd = () => { if (this.loop) { this.seek(Math.max(0, -this.offset)); this.play(); } else this.b.video.pause(); });
    a.loop = false; b.loop = false;
  }
  get duration() { return this.a.duration; }
  get currentTime() { return this.a.currentTime; }
  get paused() { return this.a.paused; }
  get rate() { return this.a.rate; }
  get frame() { return this.a.frame; }
  get markers() { return this.a.markers; }
  _bt() { return this.a.currentTime + this.offset; }
  _sync() {
    const want = this._bt();
    if (want < 0 || want > this.b.duration) { if (!this.b.paused) this.b.video.pause(); return; }
    if (!this.a.paused) {
      if (this.b.paused) { this.b.video.playbackRate = this.a.rate; this.b.video.play().catch(() => {}); }
      if (Math.abs(this.b.currentTime - want) > 1.5 / this.b.fps) this.b.seek(want, { silent: true });
    } else if (Math.abs(this.b.currentTime - want) > 0.5 / this.b.fps) this.b.seek(want, { silent: true });
  }
  play() { this.b.video.playbackRate = this.a.rate; this.a.play(); this._sync(); }
  pause() { this.a.pause(); this.b.video.pause(); this._sync(); }
  toggle() { this.paused ? this.play() : this.pause(); }
  seek(t) { this.a.seek(t); this.b.seek(t + this.offset, { silent: true }); }
  async step(n) { this.a.step(n); await this.a.seeked(); this.b.seek(this._bt(), { silent: true }); }
  setRate(r) { this.a.setRate(r); this.b.video.playbackRate = r; }
  setLoop(on) { this.loop = on; this.emit('state'); }
  destroy() { this._offs.forEach(f => f()); this.a.video.removeEventListener('ended', this._onEnd); }
}

// Barra de controles. group = Player o LinkedGroup.
export function mountControls(host, group, { linked = false } = {}) {
  host.innerHTML = `
  <div class="player ${linked ? 'is-linked' : ''}">
    <div class="player__row">
      <span class="player__time num" data-cur>0:00,00</span>
      <div class="scrub2">
        <div class="scrub2__markers" data-markers></div>
        <input type="range" class="range" min="0" max="1000" step="1" value="0" aria-label="Posición del vídeo" data-range>
      </div>
      <span class="player__time num" data-dur style="text-align:right">0:00,00</span>
    </div>
    <div class="fine" data-fine role="slider" tabindex="0" aria-label="Avance fino: desliza para moverte fotograma a fotograma" aria-valuetext=""></div>
    <div class="player__row player__row--main">
      <button class="ibtn" data-loop aria-label="Repetir en bucle" aria-pressed="false">${icon('repeat')}</button>
      <span class="player__mid">
        <button class="ibtn ibtn--lg" data-prev aria-label="Fotograma anterior">${icon('step-back')}</button>
        <button class="player__play" data-play aria-label="Reproducir">${icon('play')}</button>
        <button class="ibtn ibtn--lg" data-next aria-label="Fotograma siguiente">${icon('step-forward')}</button>
      </span>
      <button class="chip chip--speed num" data-rate>1×</button>
    </div>
  </div>`;
  const q = s => host.querySelector(s);
  const range = q('[data-range]'), cur = q('[data-cur]'), dur = q('[data-dur]'), fine = q('[data-fine]');
  let dragging = false;
  const update = () => {
    const d = group.duration || 0, t = group.currentTime || 0;
    if (!dragging) range.value = d ? Math.round(t / d * 1000) : 0;
    range.style.setProperty('--p', (d ? t / d * 100 : 0) + '%');
    cur.textContent = fmtTime(t); dur.textContent = fmtTime(d);
    fine.setAttribute('aria-valuetext', `Fotograma ${group.frame}, ${fmtTime(t)}`);
    fine.style.backgroundPositionX = `${-(group.frame * 12) % 12000}px`;
  };
  const state = () => {
    const p = q('[data-play]');
    p.innerHTML = icon(group.paused ? 'play' : 'pause');
    p.setAttribute('aria-label', group.paused ? 'Reproducir' : 'Pausa');
    const r = q('[data-rate]');
    r.textContent = rateLabel(group.rate);
    r.setAttribute('aria-label', `Velocidad: ${rateSpoken(group.rate) || group.rate}. Toca para cambiar`);
    const l = q('[data-loop]');
    l.setAttribute('aria-pressed', String(!!group.loop)); l.classList.toggle('is-on', !!group.loop);
    update();
  };
  const markers = () => {
    const d = group.duration || 1;
    q('[data-markers]').innerHTML = (group.markers || []).map(m =>
      `<button class="phase phase--btn" style="left:${Math.min(100, m.t_ms / 10 / d)}%" data-mt="${m.t_ms}" aria-label="Ir a ${esc(phaseName(m.phase))}">${esc(phaseShort(m.phase))}</button>`).join('');
  };
  q('[data-markers]').addEventListener('click', e => { const b = e.target.closest('[data-mt]'); if (b) { group.pause(); group.seek(+b.dataset.mt / 1000 + 0.3 / group.fps); } });
  range.addEventListener('input', () => { dragging = true; if (!group.paused) group.pause(); group.seek(range.value / 1000 * group.duration); });
  range.addEventListener('change', () => { dragging = false; });
  q('[data-play]').onclick = () => group.toggle();
  q('[data-prev]').onclick = () => group.step(-1);
  q('[data-next]').onclick = () => group.step(1);
  q('[data-loop]').onclick = () => group.setLoop(!group.loop);
  q('[data-rate]').onclick = () => { const i = RATES.indexOf(group.rate); group.setRate(RATES[(i + 1) % RATES.length]); };
  // rueda de avance fino
  let fx = null, ff = 0;
  fine.addEventListener('pointerdown', e => { fx = e.clientX; ff = group.frame; fine.setPointerCapture?.(e.pointerId); if (!group.paused) group.pause(); });
  fine.addEventListener('pointermove', e => { if (fx == null) return; const df = Math.round((e.clientX - fx) / 12); group.seek((ff + df + 0.3) / group.fps); });
  fine.addEventListener('pointerup', () => { fx = null; });
  fine.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { group.step(1); e.preventDefault(); } if (e.key === 'ArrowLeft') { group.step(-1); e.preventDefault(); } });
  const offs = [group.on('time', update), group.on('state', state)];
  if (group.on && !linked) offs.push(group.on('markers', markers));
  state(); markers();
  const onKey = e => {
    if (e.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('.sheet-backdrop')) return;
    if (e.key === ' ') { e.preventDefault(); group.toggle(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); group.step(e.shiftKey ? 10 : 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); group.step(e.shiftKey ? -10 : -1); }
  };
  document.addEventListener('keydown', onKey);
  return { destroy() { offs.forEach(f => f()); document.removeEventListener('keydown', onKey); }, refreshMarkers: markers };
}

export const PHASES = [
  { id: 'hack', short: 'H', name: 'Hack (despegue)' },
  { id: 'release', short: 'L', name: 'Liberación' },
  { id: 'hog', short: 'G', name: 'Línea hog' }
];
export const phaseShort = id => (PHASES.find(p => p.id === id) || { short: '•' }).short;
export const phaseName = id => (PHASES.find(p => p.id === id) || { name: id }).name;
