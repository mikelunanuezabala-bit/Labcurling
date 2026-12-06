// Exporta a MP4 un vídeo con sus dibujos, o un comentario de voz completo (vídeo + dibujos + voz).
// Usa WebCodecs (codificador del propio navegador) y mp4-muxer (licencia MIT, en vendor/).
import { Muxer, ArrayBufferTarget } from './mp4-muxer.mjs';
import { renderAll } from './draw.js';
import { stateAt } from './voiceover.js';
import { makeVideoEl } from './media.js';

const OUT_FPS = 30;
const CREDIT = '© Mikel Unanue · Lab Curling · Prohibida su difusión sin consentimiento';

export function exportSupported() { return 'VideoEncoder' in window && 'VideoFrame' in window; }

async function pickCodec(width, height) {
  const list = ['avc1.640028', 'avc1.4D4028', 'avc1.42E028', 'avc1.42E01F'];
  for (const codec of list) {
    try {
      const cfg = { codec, width, height, bitrate: 6_000_000, framerate: OUT_FPS, avc: { format: 'avc' } };
      const r = await VideoEncoder.isConfigSupported(cfg);
      if (r.supported) return cfg;
    } catch (e) {}
  }
  return null;
}

async function audioTrack(audioBlob) {
  if (!audioBlob || !('AudioEncoder' in window) || !('AudioData' in window)) return null;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    const buf = await ac.decodeAudioData(await audioBlob.arrayBuffer());
    ac.close?.();
    // AAC es lo más compatible (WhatsApp, iPhone); si el navegador no lo codifica, se prueba Opus.
    const tries = [
      { mux: 'aac', cfg: { codec: 'mp4a.40.2', sampleRate: buf.sampleRate, numberOfChannels: 1, bitrate: 96000 } },
      { mux: 'opus', cfg: { codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 64000 } }
    ];
    for (const t of tries) {
      try {
        const ok = await AudioEncoder.isConfigSupported(t.cfg);
        if (ok.supported) return { buf: t.cfg.sampleRate === buf.sampleRate ? buf : await resample(buf, t.cfg.sampleRate), ...t };
      } catch (e) {}
    }
    return null;
  } catch (e) { return null; }
}

async function resample(buf, sr) {
  const oc = new OfflineAudioContext(1, Math.ceil(buf.duration * sr), sr);
  const src = oc.createBufferSource(); src.buffer = buf; src.connect(oc.destination); src.start();
  return oc.startRendering();
}

function seekTo(v, t) {
  return new Promise(res => {
    if (Math.abs(v.currentTime - t) < 1e-4 && !v.seeking) return res();
    const done = () => { v.removeEventListener('seeked', done); res(); };
    v.addEventListener('seeked', done);
    v.currentTime = t;
    setTimeout(done, 3000);
  });
}

/**
 * opts: { blob, meta, anns, calib, overlay(ctx, o, t), view(t) → {cx, cy, z} zoom virtual, start, end (s), rate (vídeo sencillo), vo + audioBlob (comentario), onProgress(0..1), signal }
 * Devuelve { blob, hasAudio }
 */
export async function exportMp4(opts) {
  if (!exportSupported()) throw new Error('Este navegador no puede crear vídeos. Prueba con Safari (iOS 17 o posterior) o con Chrome.');
  const { blob, meta, calib, onProgress, signal } = opts;
  const url = URL.createObjectURL(blob);
  const v = makeVideoEl(url);
  v.style.cssText = 'position:fixed;left:-9999px;top:0;width:4px;height:4px';
  document.body.appendChild(v);
  let encoder, aenc;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('No se puede leer el vídeo.')); });
    const vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.min(1, 1280 / Math.max(vw, vh));
    const W = Math.round(vw * s / 2) * 2, H = Math.round(vh * s / 2) * 2;
    const cfg = await pickCodec(W, H);
    if (!cfg) throw new Error('Este navegador no tiene un codificador de vídeo compatible.');
    const isVo = !!opts.vo;
    const at = isVo ? await audioTrack(opts.audioBlob) : null;

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target, fastStart: 'in-memory',
      video: { codec: 'avc', width: W, height: H, frameRate: OUT_FPS },
      ...(at ? { audio: { codec: at.mux, sampleRate: at.cfg.sampleRate, numberOfChannels: 1 } } : {})
    });
    let encErr = null;
    encoder = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { encErr = e; } });
    encoder.configure(cfg);

    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const srcDur = v.duration;
    const t0 = Math.max(0, opts.start || 0), t1 = Math.min(srcDur, opts.end || srcDur);   // tramo (un tiro de un partido)
    const outDur = isVo ? opts.vo.duration_ms / 1000 : Math.max(0.1, t1 - t0) / (opts.rate || 1);
    const N = Math.max(1, Math.ceil(outDur * OUT_FPS));
    const rect = { x: 0, y: 0, w: W, h: H };
    let lastT = -1;
    const srcFps = meta.fps || 30;

    for (let i = 0; i < N; i++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      if (encErr) throw encErr;
      const tOut = i / OUT_FPS;
      let tv, anns;
      if (isVo) { const st = stateAt(opts.vo, tOut * 1000, srcDur); tv = st.vt; anns = st.anns; }
      else { tv = t0 + tOut * (opts.rate || 1); anns = opts.anns || []; }
      tv = Math.min(Math.max(0, tv), srcDur - 0.001);
      if (Math.abs(tv - lastT) > 0.5 / srcFps) { await seekTo(v, tv); lastT = tv; }
      // zoom virtual (opcional): recorte del vídeo original que sigue a la piedra
      const zv = opts.view?.(tv);
      let R = rect;
      if (zv && zv.z > 1.001) {
        const sw = vw / zv.z, sh = vh / zv.z, sx = Math.min(vw - sw, Math.max(0, zv.cx * vw - sw / 2)), sy = Math.min(vh - sh, Math.max(0, zv.cy * vh - sh / 2));
        ctx.drawImage(v, sx, sy, sw, sh, 0, 0, W, H);
        R = { x: -sx * W / sw, y: -sy * H / sh, w: vw * W / sw, h: vh * H / sh };
      } else ctx.drawImage(v, 0, 0, W, H);
      opts.overlay?.(ctx, { rect: R, vw, vh, calib, out: { w: W, h: H } }, tv);   // esqueleto de la IA, si está visible
      renderAll(ctx, anns, { rect: R, vw, vh, calib });
      // autoría
      const fs = Math.max(11, Math.round(H * 0.022));
      ctx.font = `600 ${fs}px system-ui, sans-serif`;
      ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(CREDIT).width;
      ctx.fillStyle = 'rgba(15,20,26,.55)'; ctx.fillRect(W - tw - fs * 1.4, H - fs * 1.9, tw + fs, fs * 1.6);
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillText(CREDIT, W - tw - fs * 0.9, H - fs * 0.5);

      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / OUT_FPS), duration: Math.round(1e6 / OUT_FPS) });
      encoder.encode(frame, { keyFrame: i % (OUT_FPS * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 4));
      onProgress?.(at ? (i + 1) / N * 0.95 : (i + 1) / N);
    }
    await encoder.flush();

    if (at) {
      aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: e => { encErr = e; } });
      aenc.configure(at.cfg);
      const data = at.buf.getChannelData(0), sr = at.buf.sampleRate, step = 4096;
      const total = Math.min(data.length, Math.ceil(outDur * sr));
      for (let o = 0; o < total; o += step) {
        const n = Math.min(step, total - o);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round(o / sr * 1e6), data: data.slice(o, o + n) });
        aenc.encode(ad); ad.close();
      }
      await aenc.flush();
      if (encErr) throw encErr;
    }
    muxer.finalize();
    onProgress?.(1);
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), hasAudio: !!at, audioCodec: at?.mux, wantedAudio: isVo };
  } finally {
    try { encoder?.state !== 'closed' && encoder?.close(); } catch (e) {}
    try { aenc?.state !== 'closed' && aenc?.close(); } catch (e) {}
    v.remove(); URL.revokeObjectURL(url);
  }
}
