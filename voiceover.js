// Comentario de voz: se graba el micrófono y, aparte, cada acción (reproducir, pausar, saltar,
// cambiar velocidad, dibujar) con su instante. Al reproducirlo se recrea todo dentro de la app.
// No se graba la pantalla porque en iPhone no es posible desde una web.

function pickMime() {
  const opts = ['audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm'];
  for (const m of opts) if (window.MediaRecorder?.isTypeSupported?.(m)) return m;
  return '';
}

export class VoiceoverRecorder {
  constructor(player) { this.player = player; this.events = []; this.pausedMs = 0; }
  static supported() { return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder); }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    this.mime = pickMime();
    this.rec = new MediaRecorder(this.stream, this.mime ? { mimeType: this.mime } : undefined);
    this.chunks = [];
    // Cada segundo llega un trozo de audio: se avisa para guardar un borrador (por si se cierra la app).
    this.rec.ondataavailable = e => { if (e.data?.size) { this.chunks.push(e.data); this.onchunk?.(); } };
    const p = this.player;
    this.init = { vt: p.currentTime, rate: p.rate, playing: !p.paused, anns: p.anns.map(a => ({ ...a })) };
    this.t0 = performance.now();
    this.off = p.on('action', ev => this.log(ev.type, { vt: ev.vt, rate: ev.rate }));
    this.rec.start(1000);
    this.state = 'recording';
  }
  now() { return Math.round((this._pauseStart ?? performance.now()) - this.t0 - this.pausedMs); }
  log(type, data = {}) { if (this.state === 'recording') this.events.push({ t: this.now(), type, ...data }); }
  // Estado actual para guardarlo como borrador
  snapshot() {
    return { duration_ms: this.now(), events: this.events.slice(), init: this.init, mime: this.mime || this.chunks[0]?.type || 'audio/mp4',
      blob: new Blob(this.chunks, { type: this.mime || this.chunks[0]?.type || 'audio/mp4' }) };
  }
  pause() {
    if (this.state !== 'recording') return;
    if (!this.player.paused) this.player.pause();
    this._pauseStart = performance.now(); this.rec.pause(); this.state = 'paused';
  }
  resume() {
    if (this.state !== 'paused') return;
    this.pausedMs += performance.now() - this._pauseStart; this._pauseStart = null;
    this.rec.resume(); this.state = 'recording';
  }
  async stop() {
    if (this.state === 'paused') this.resume();
    const duration_ms = this.now();
    this.state = 'stopped';
    this.off?.();
    const blob = await new Promise(res => {
      this.rec.onstop = () => res(new Blob(this.chunks, { type: this.mime || this.chunks[0]?.type || 'audio/mp4' }));
      this.rec.stop();
    });
    this.stream.getTracks().forEach(t => t.stop());
    return { duration_ms, events: this.events, init: this.init, mime: blob.type, blob };
  }
  cancel() {
    this.off?.();
    try { this.rec?.stop(); } catch (e) {}
    this.stream?.getTracks().forEach(t => t.stop());
    this.state = 'stopped';
  }
}

// Estado del vídeo y de los dibujos en el instante ms del comentario.
export function stateAt(vo, ms, duration) {
  const st = { vt: vo.init.vt, rate: vo.init.rate || 1, playing: !!vo.init.playing, anns: [...(vo.init.anns || [])] };
  let last = 0;
  const adv = upto => {
    if (st.playing) {
      st.vt += (upto - last) / 1000 * st.rate;
      if (duration && st.vt >= duration) { st.vt = duration; st.playing = false; }
    }
    last = upto;
  };
  for (const ev of vo.events) {
    if (ev.t > ms) break;
    adv(ev.t);
    switch (ev.type) {
      case 'play': st.playing = true; if (ev.vt != null) st.vt = ev.vt; break;
      case 'pause': st.playing = false; if (ev.vt != null) st.vt = ev.vt; break;
      case 'seek': if (ev.vt != null) st.vt = ev.vt; break;
      case 'rate': st.rate = ev.rate; if (ev.vt != null) st.vt = ev.vt; break;
      case 'ann-add': st.anns.push(ev.a); break;
      case 'ann-undo': st.anns.pop(); break;
      case 'ann-clear': st.anns = []; break;
    }
  }
  adv(ms);
  return st;
}

// Reproduce un comentario guardado sobre un Player (en modo solo lectura).
export class VoiceoverPlayback {
  constructor(player, vo, audioBlob) {
    this.p = player; this.vo = vo;
    this.audioUrl = URL.createObjectURL(audioBlob);
    this.audio = new Audio(this.audioUrl);
    this.audio.preload = 'auto';
    this.duration = vo.duration_ms / 1000;
    this.p.setAnnotations([]);
    this._apply(0, true);
    const tick = () => {
      if (this._dead) return;
      this._apply(this.audio.currentTime * 1000);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    this.audio.addEventListener('ended', () => { this.p.video.pause(); this.onstate?.(); });
  }
  get paused() { return this.audio.paused; }
  get currentTime() { return this.audio.currentTime; }
  _apply(ms, force = false) {
    const st = stateAt(this.vo, ms, this.p.duration);
    if (st.anns !== this._lastAnns) { this.p.setTemp(st.anns); this._lastAnns = st.anns; }
    const v = this.p.video;
    if (!this.audio.paused && st.playing) {
      if (v.playbackRate !== st.rate) v.playbackRate = st.rate;
      if (v.paused) v.play().catch(() => {});
      if (Math.abs(v.currentTime - st.vt) > 0.15) v.currentTime = st.vt;
    } else {
      if (!v.paused) v.pause();
      if (force || Math.abs(v.currentTime - st.vt) > 0.5 / this.p.fps) v.currentTime = st.vt;
    }
  }
  play() { if (this.audio.ended) this.audio.currentTime = 0; this.audio.play(); this.onstate?.(); }
  pause() { this.audio.pause(); this._apply(this.audio.currentTime * 1000, true); this.onstate?.(); }
  toggle() { this.paused ? this.play() : this.pause(); }
  seek(sec) { this.audio.currentTime = Math.max(0, Math.min(this.duration, sec)); this._apply(sec * 1000, true); }
  destroy() { this._dead = true; cancelAnimationFrame(this._raf); this.audio.pause(); URL.revokeObjectURL(this.audioUrl); }
}
