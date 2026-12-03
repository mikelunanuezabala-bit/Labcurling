// Lectura de vídeos importados: duración, tamaño, miniatura y fotogramas por segundo.

const FPS_STEPS = [24, 25, 30, 50, 60, 100, 120, 240];

function once(el, ev, timeout = 8000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => { el.removeEventListener(ev, h); rej(new Error('timeout ' + ev)); }, timeout);
    const h = () => { clearTimeout(t); el.removeEventListener(ev, h); res(); };
    el.addEventListener(ev, h);
  });
}

export function makeVideoEl(src) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
  v.src = src;
  return v;
}

// Mide los fps reproduciendo un momento con requestVideoFrameCallback; si no se puede, devuelve null.
async function detectFps(v) {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return null;
  const times = [];
  return new Promise(resolve => {
    let stopped = false;
    const finish = () => {
      if (stopped) return; stopped = true;
      v.pause();
      const d = [];
      for (let i = 1; i < times.length; i++) { const x = times[i] - times[i - 1]; if (x > 0.0005) d.push(x); }
      if (d.length < 3) return resolve(null);
      d.sort((a, b) => a - b);
      const minDelta = d[Math.floor(d.length * 0.1)];     // el salto más pequeño habitual = 1 fotograma
      const fps = 1 / minDelta;
      resolve(FPS_STEPS.reduce((best, s) => Math.abs(s - fps) < Math.abs(best - fps) ? s : best, 30));
    };
    const cb = (_, meta) => { times.push(meta.mediaTime); if (times.length < 40 && !stopped) v.requestVideoFrameCallback(cb); else finish(); };
    v.requestVideoFrameCallback(cb);
    v.playbackRate = 0.25;   // a velocidad lenta el navegador pinta todos los fotogramas
    v.play().catch(() => finish());
    setTimeout(finish, 2500);
  });
}

export async function readVideo(file) {
  const url = URL.createObjectURL(file);
  const v = makeVideoEl(url);
  v.style.cssText = 'position:fixed;left:-9999px;width:2px;height:2px';
  document.body.appendChild(v);
  try {
    await once(v, 'loadedmetadata');
    if (!v.videoWidth) throw new Error('sin imagen');
    const duration_ms = Math.round((isFinite(v.duration) ? v.duration : 0) * 1000);
    let fps = await detectFps(v).catch(() => null);
    // miniatura
    const t = Math.min(0.5, (v.duration || 1) * 0.2);
    v.currentTime = t;
    await once(v, 'seeked').catch(() => {});
    const w = 320, h = Math.round(320 * v.videoHeight / v.videoWidth);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    const thumb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.7));
    return { duration_ms, width: v.videoWidth, height: v.videoHeight, fps: fps || 30, fps_detected: !!fps, thumb };
  } finally {
    v.remove(); URL.revokeObjectURL(url);
  }
}

export function pickFiles({ capture = false, multiple = true } = {}) {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'video/*'; inp.multiple = multiple && !capture;
    if (capture) inp.setAttribute('capture', 'environment');
    inp.style.display = 'none';
    inp.onchange = () => { resolve([...inp.files]); inp.remove(); };
    document.body.appendChild(inp);
    inp.click();
  });
}
