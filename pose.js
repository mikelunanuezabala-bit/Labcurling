// Análisis automático del cuerpo con IA (MediaPipe Pose Landmarker, de Google, licencia Apache 2.0).
// Todo se calcula en el propio dispositivo: el vídeo nunca sale del móvil.
// Los archivos del motor (unos 24 MB) se descargan la primera vez que se usa y quedan guardados para usar sin conexión.

const BASE = new URL('./', import.meta.url).href;
export const MODEL = 'pose_landmarker_full';
export const VIS_OK = 0.5;              // por debajo, el punto se considera dudoso
const MAX_SIDE = 640;                   // tamaño de análisis (más grande no mejora y es más lento)
const MAX_RATE = 60;                    // análisis por segundo de vídeo como máximo (vídeos a cámara lenta)

// Índices de MediaPipe
export const L = { NOSE: 0, LSH: 11, RSH: 12, LEL: 13, REL: 14, LWR: 15, RWR: 16, LHI: 23, RHI: 24, LKN: 25, RKN: 26, LAN: 27, RAN: 28, LHE: 29, RHE: 30, LFT: 31, RFT: 32 };
export const POINT_NAMES = {
  0: 'Cabeza', 11: 'Hombro izquierdo', 12: 'Hombro derecho', 13: 'Codo izquierdo', 14: 'Codo derecho', 15: 'Muñeca izquierda', 16: 'Muñeca derecha',
  23: 'Cadera izquierda', 24: 'Cadera derecha', 25: 'Rodilla izquierda', 26: 'Rodilla derecha', 27: 'Tobillo izquierdo', 28: 'Tobillo derecho', 31: 'Pie izquierdo', 32: 'Pie derecho'
};
export const KEY_POINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32];
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30], [29, 31], [30, 32]];

export const MODES = {
  lado: { label: 'Lateral', desc: 'Grabado de lado, a la altura de la cadera. Mide ángulos de rodillas, tronco y brazo.' },
  frente: { label: 'Frontal', desc: 'Grabado desde detrás del hack o de frente. Mide la alineación: hombros, cadera, mano y cabeza.' }
};

// Lo que se mide en cada vista. key, nombre, unidad y colores para la gráfica.
export const METRICS = {
  lado: [
    { key: 'knee_front', label: 'Rodilla delantera', unit: '°', color: '#5b9dff' },
    { key: 'knee_back', label: 'Rodilla trasera', unit: '°', color: '#b8c2cf' },
    { key: 'trunk', label: 'Inclinación del tronco', unit: '°', color: '#FFD618' },
    { key: 'elbow', label: 'Codo del brazo de la piedra', unit: '°', color: '#ff6b5e' },
    { key: 'hip_h', label: 'Altura de cadera', unit: '%', color: '#4CC38A' }
  ],
  frente: [
    { key: 'sh_tilt', label: 'Inclinación de hombros', unit: '°', color: '#5b9dff' },
    { key: 'hip_tilt', label: 'Inclinación de cadera', unit: '°', color: '#4CC38A' },
    { key: 'hand_off', label: 'Mano de la piedra respecto a la cadera', unit: '%', color: '#ff6b5e' },
    { key: 'head_off', label: 'Cabeza respecto a la cadera', unit: '%', color: '#FFD618' }
  ]
};

// ---------- Motor ----------
let enginePromise = null;
let lastTs = 0;   // el motor exige marcas de tiempo siempre crecientes, también entre análisis
export function loadEngine(onStatus) {
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    onStatus?.('Preparando la IA (la primera vez descarga unos 24 MB)…');
    const vision = await import(BASE + 'vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks(BASE.replace(/\/$/, ''));
    const make = delegate => vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: BASE + MODEL + '.task', delegate },
      runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5
    });
    try { return await make('GPU'); } catch (e) { return await make('CPU'); }
  })();
  enginePromise.catch(() => { enginePromise = null; });
  return enginePromise;
}

// Motor para varias personas (barredores)
let multiPromise = null;
export function loadMultiEngine(onStatus) {
  if (multiPromise) return multiPromise;
  multiPromise = (async () => {
    onStatus?.('Preparando la IA (la primera vez descarga unos 24 MB)…');
    const vision = await import(BASE + 'vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks(BASE.replace(/\/$/, ''));
    const make = delegate => vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: BASE + MODEL + '.task', delegate },
      runningMode: 'VIDEO', numPoses: 5, minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4
    });
    try { return await make('GPU'); } catch (e) { return await make('CPU'); }
  })();
  multiPromise.catch(() => { multiPromise = null; });
  return multiPromise;
}

/**
 * Barredores de un tiro: para cada lado de la piedra, inclinación del tronco y ángulo del palo de la escoba
 * (la recta entre las dos manos, que van sobre el palo), medidos respecto a la vertical de la imagen.
 * shot: { times[ms], pts[[x,y,r]] }. Devuelve { rate, times[], izq: [{trunk, stick}|null], der: [...] }
 */
export async function analyzeSweepers(blob, shot, { signal, onProgress, rate = 10 } = {}) {
  const engine = await loadMultiEngine(s => onProgress?.(0, s));
  const url = URL.createObjectURL(blob), v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('No puedo abrir el vídeo.')); });
    const vw = v.videoWidth, vh = v.videoHeight, sc = Math.min(1, MAX_SIDE / Math.max(vw, vh));
    const cv = document.createElement('canvas'); cv.width = Math.round(vw * sc); cv.height = Math.round(vh * sc);
    const ctx = cv.getContext('2d');
    const out = { rate, times: [], izq: [], der: [] };
    const t0 = shot.times[0], t1 = shot.times[shot.times.length - 1], n = Math.max(1, Math.floor((t1 - t0) / 1000 * rate));
    const deg = r => r * 180 / Math.PI;
    for (let k = 0; k <= n; k++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      const tm = t0 + k * 1000 / rate;
      let j = 0, bd = 1e9; shot.times.forEach((x, i) => { if (shot.pts[i] && Math.abs(x - tm) < bd) { bd = Math.abs(x - tm); j = i; } });
      const st = shot.pts[j];
      await new Promise(res => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = tm / 1000; });
      ctx.drawImage(v, 0, 0, cv.width, cv.height);
      lastTs += Math.max(1, Math.round(1000 / rate));
      const r = engine.detectForVideo(cv, lastTs);
      const pick = { izq: null, der: null };
      if (st && bd < 200) {
        const sx = st[0] * vw, sy = st[1] * vh, sr = st[2] * vw;
        for (const lm of r.landmarks || []) {
          const P = lm.map(p => [p.x * vw, p.y * vh, p.visibility ?? 1]);
          if (Math.min(P[11][2], P[12][2], P[23][2], P[24][2], P[15][2], P[16][2]) < 0.4) continue;
          const hip = [(P[23][0] + P[24][0]) / 2, (P[23][1] + P[24][1]) / 2], sh = [(P[11][0] + P[12][0]) / 2, (P[11][1] + P[12][1]) / 2];
          const torso = Math.hypot(sh[0] - hip[0], sh[1] - hip[1]);
          // barredor = persona cuyas manos están cerca de la piedra
          const hand = P[15][1] > P[16][1] ? P[15] : P[16], dist = Math.hypot(hand[0] - sx, hand[1] - sy);
          if (dist > Math.max(3 * torso, 14 * sr)) continue;
          const side = hip[0] < sx ? 'izq' : 'der';
          const trunk = Math.abs(deg(Math.atan2(sh[0] - hip[0], hip[1] - sh[1])));
          const a = P[15], b = P[16], stick = Math.abs(deg(Math.atan2(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))));
          const m = { trunk, stick, d: dist };
          if (!pick[side] || dist < pick[side].d) pick[side] = m;
        }
      }
      out.times.push(Math.round(tm)); out.izq.push(pick.izq); out.der.push(pick.der);
      if (k % 2 === 0) { onProgress?.(k / n, `Analizando los barredores… ${Math.round(k / n * 100)} %`); await new Promise(r => setTimeout(r, 0)); }
    }
    return out;
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
export function sweeperSummary(sw) {
  if (!sw) return null;
  const med = a => { const v = a.filter(x => x != null).sort((p, q) => p - q); return v.length >= 3 ? v[v.length >> 1] : null; };
  const out = {};
  for (const sd of ['izq', 'der']) {
    const L = sw[sd] || [];
    out[sd] = { trunk: med(L.map(x => x?.trunk ?? null)), stick: med(L.map(x => x?.stick ?? null)), n: L.filter(Boolean).length };
  }
  return out;
}

const pack = lm => {
  const out = new Array(lm.length * 3);
  lm.forEach((p, i) => { out[i * 3] = Math.round(p.x * 10000); out[i * 3 + 1] = Math.round(p.y * 10000); out[i * 3 + 2] = Math.round((p.visibility ?? 1) * 100); });
  return out;
};
// Devuelve [[x,y,vis], ...] normalizado (0–1). Aplica correcciones manuales del fotograma.
export function unpack(arr, ov) {
  if (!arr) return null;
  const pts = [];
  for (let i = 0; i < arr.length / 3; i++) pts.push([arr[i * 3] / 10000, arr[i * 3 + 1] / 10000, arr[i * 3 + 2] / 100]);
  if (ov) for (const k in ov) pts[+k] = [ov[k][0], ov[k][1], 1, true];
  return pts;
}

// Recorre el vídeo fotograma a fotograma y guarda los puntos del cuerpo.
export async function analyzeVideo(blob, { fps = 30, onProgress, signal } = {}) {
  const engine = await loadEngine(s => onProgress?.(0, s));
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('No puedo abrir el vídeo.')); });
    const dur = v.duration, vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.min(1, MAX_SIDE / Math.max(vw, vh));
    const cv = document.createElement('canvas'); cv.width = Math.round(vw * s); cv.height = Math.round(vh * s);
    const ctx = cv.getContext('2d', { willReadFrequently: false });
    const rate = Math.min(fps || 30, MAX_RATE), step = 1 / rate;
    const n = Math.max(1, Math.floor(dur * rate));
    const times = [], lms = [];
    for (let i = 0; i < n; i++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      const t = Math.min(dur - 0.001, (i + 0.5) * step);
      await new Promise(res => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = t; });
      ctx.drawImage(v, 0, 0, cv.width, cv.height);
      lastTs += Math.max(1, Math.round(step * 1000));
      const r = engine.detectForVideo(cv, lastTs);
      times.push(Math.round(t * 1000));
      lms.push(r.landmarks?.[0] ? pack(r.landmarks[0]) : null);
      if (i % 3 === 0) { onProgress?.((i + 1) / n, `Analizando… ${Math.round((i + 1) / n * 100)} %`); await new Promise(r => setTimeout(r, 0)); }
    }
    return { model: MODEL, w: vw, h: vh, rate, times, lm: lms };
  } finally {
    v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url);
  }
}

// Fotograma analizado más cercano al tiempo t (segundos). Devuelve índice o -1.
export function indexAt(rec, t) {
  const ms = t * 1000, T = rec.times;
  if (!T.length) return -1;
  let lo = 0, hi = T.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] < ms) lo = m + 1; else hi = m; }
  if (lo > 0 && Math.abs(T[lo - 1] - ms) < Math.abs(T[lo] - ms)) lo--;
  return Math.abs(T[lo] - ms) <= 1000 / rec.rate * 1.5 ? lo : -1;
}
export const pointsAt = (rec, i) => (i < 0 ? null : unpack(rec.lm[i], rec.overrides?.[i]));

// ---------- Cálculos ----------
const deg = r => r * 180 / Math.PI;
function ang3(a, b, c, W, H) {
  const v1 = [(a[0] - b[0]) * W, (a[1] - b[1]) * H], v2 = [(c[0] - b[0]) * W, (c[1] - b[1]) * H];
  const n = Math.hypot(...v1) * Math.hypot(...v2);
  return n ? deg(Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / n)))) : NaN;
}
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.min(a[2], b[2])];
const ok = (...ps) => ps.every(p => p && p[2] >= VIS_OK);
const tilt = (a, b, W, H) => deg(Math.atan2((b[1] - a[1]) * H, Math.abs((b[0] - a[0]) * W) || 1e-6));

// Sentido de avance en vista lateral: -1 hacia la izquierda, 1 hacia la derecha (por dónde mira la cabeza).
export function travelDir(rec) {
  let votes = 0;
  for (let i = 0; i < rec.lm.length; i++) {
    const p = pointsAt(rec, i); if (!p) continue;
    const hip = mid(p[23], p[24]);
    if (p[0][2] >= VIS_OK) votes += Math.sign(p[0][0] - hip[0]);
  }
  return votes < 0 ? -1 : 1;
}

// Qué piernas y brazo usar en este fotograma, y los valores medidos.
// Devuelve { values: {key: número|null}, parts: {...índices usados}, dubious: {key: true} }
export function measure(p, mode, W, H, dir = 1) {
  const values = {}, dubious = {}, parts = {};
  if (!p) return { values, dubious, parts };
  const hip = mid(p[23], p[24]), sh = mid(p[11], p[12]);
  const set = (k, v, good) => { values[k] = isFinite(v) ? v : null; if (!good) dubious[k] = true; };
  if (mode === 'lado') {
    // pierna delantera = tobillo más adelantado en el sentido de avance
    const front = (p[27][0] - p[28][0]) * dir > 0 ? 'L' : 'R';
    const leg = s => s === 'L' ? [23, 25, 27] : [24, 26, 28];
    const fl = leg(front), bl = leg(front === 'L' ? 'R' : 'L');
    // brazo de la piedra = muñeca más baja (más cerca del hielo)
    const arm = p[15][1] > p[16][1] ? [11, 13, 15] : [12, 14, 16];
    parts.front = fl; parts.back = bl; parts.arm = arm;
    set('knee_front', ang3(p[fl[0]], p[fl[1]], p[fl[2]], W, H), ok(p[fl[0]], p[fl[1]], p[fl[2]]));
    set('knee_back', ang3(p[bl[0]], p[bl[1]], p[bl[2]], W, H), ok(p[bl[0]], p[bl[1]], p[bl[2]]));
    set('elbow', ang3(p[arm[0]], p[arm[1]], p[arm[2]], W, H), ok(p[arm[0]], p[arm[1]], p[arm[2]]));
    set('trunk', Math.abs(deg(Math.atan2((hip[1] - sh[1]) * H, Math.abs((sh[0] - hip[0]) * W) || 1e-6))), ok(p[11], p[12], p[23], p[24]));
    // altura de cadera sobre el tobillo trasero, en % de la longitud de la pierna (100 % = de pie)
    const legLen = Math.hypot((p[bl[0]][0] - p[bl[1]][0]) * W, (p[bl[0]][1] - p[bl[1]][1]) * H) + Math.hypot((p[bl[1]][0] - p[bl[2]][0]) * W, (p[bl[1]][1] - p[bl[2]][1]) * H);
    const ground = Math.max(p[27][1], p[28][1]);
    set('hip_h', legLen ? (ground - hip[1]) * H / legLen * 100 : NaN, ok(p[23], p[24], p[27], p[28], p[bl[1]]));
  } else {
    const swidth = Math.abs((p[11][0] - p[12][0]) * W) || 1;
    // mano de la piedra = la muñeca más cerca del centro del cuerpo (la de la escoba va abierta)
    const hand = Math.abs(p[15][0] - hip[0]) < Math.abs(p[16][0] - hip[0]) ? 15 : 16;
    parts.hand = hand;
    set('sh_tilt', tilt(p[11], p[12], W, H) * Math.sign(p[12][0] - p[11][0] || 1), ok(p[11], p[12]));
    set('hip_tilt', tilt(p[23], p[24], W, H) * Math.sign(p[24][0] - p[23][0] || 1), ok(p[23], p[24]));
    set('hand_off', (p[hand][0] - hip[0]) * W / swidth * 100, ok(p[hand], p[23], p[24], p[11], p[12]));
    set('head_off', (p[0][0] - hip[0]) * W / swidth * 100, ok(p[0], p[23], p[24], p[11], p[12]));
  }
  return { values, dubious, parts };
}

// Serie temporal (suavizada) de cada medida, para la gráfica.
export function series(rec) {
  const W = rec.w, H = rec.h, dir = rec.mode === 'lado' ? travelDir(rec) : 1;
  const out = {};
  for (const m of METRICS[rec.mode]) out[m.key] = [];
  rec.lm.forEach((_, i) => {
    const { values, dubious } = measure(pointsAt(rec, i), rec.mode, W, H, dir);
    for (const m of METRICS[rec.mode]) out[m.key].push(values[m.key] == null || dubious[m.key] ? null : values[m.key]);
  });
  // media móvil de 5 sin cruzar huecos
  for (const k in out) {
    const a = out[k];
    out[k] = a.map((v, i) => {
      if (v == null) return null;
      let s = 0, c = 0;
      for (let j = i - 2; j <= i + 2; j++) if (a[j] != null) { s += a[j]; c++; }
      return s / c;
    });
  }
  return { dir, data: out };
}

export function stats(rec) {
  const n = rec.lm.length, det = rec.lm.filter(Boolean).length;
  let vs = 0, vc = 0;
  for (const a of rec.lm) if (a) for (const k of KEY_POINTS) { vs += a[k * 3 + 2] / 100; vc++; }
  return { frames: n, detected: det, pct: n ? Math.round(det / n * 100) : 0, vis: vc ? vs / vc : 0 };
}

export const fmtMetric = (m, v) => {
  if (v == null) return '—';
  if (m.unit === '%') return `${v > 0 && (m.key === 'hand_off' || m.key === 'head_off') ? '+' : ''}${Math.round(v)} %`;
  return `${Math.round(m.key.endsWith('tilt') ? Math.abs(v) : v)}°`;
};
export function describe(m, v) {
  if (v == null) return '';
  if (m.key === 'sh_tilt' || m.key === 'hip_tilt') return Math.abs(v) < 1 ? 'nivelados' : (v > 0 ? 'baja el lado derecho de la imagen' : 'baja el lado izquierdo de la imagen');
  if (m.key === 'hand_off' || m.key === 'head_off') return Math.abs(v) < 5 ? 'centrada' : (v > 0 ? 'hacia la derecha de la imagen' : 'hacia la izquierda de la imagen');
  if (m.key === 'trunk') return '0° = tumbado, 90° = vertical';
  if (m.key === 'hip_h') return '100 % = de pie';
  return '';
}

// ---------- Dibujo sobre el vídeo ----------
// o = {rect, vw, vh}; p = puntos; sel = índice del punto que se está corrigiendo
export function drawPose(ctx, o, p, mode, dir, { sel = -1, editing = false } = {}) {
  if (!p) return;
  const r = o.rect, k = r.w / 400;
  const S = q => [r.x + q[0] * r.w, r.y + q[1] * r.h];
  const W = o.vw, H = o.vh;
  const BLUE = '#5b9dff', YEL = '#FFD618', GREY = 'rgba(190,198,208,.75)';
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 2 * k;
  const seg = (a, b, color, w) => { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(...S(a)); ctx.lineTo(...S(b)); ctx.stroke(); };
  const lw = Math.max(2, 3 * k);
  for (const [a, b] of BONES) {
    const good = p[a][2] >= VIS_OK && p[b][2] >= VIS_OK;
    if (!good) ctx.setLineDash([4 * k, 4 * k]);
    seg(p[a], p[b], good ? BLUE : GREY, lw);
    ctx.setLineDash([]);
  }
  const { values, dubious, parts } = measure(p, mode, W, H, dir);
  const hip = mid(p[23], p[24]), sh = mid(p[11], p[12]);
  if (mode === 'lado') {
    seg(sh, hip, ok(p[11], p[12], p[23], p[24]) ? YEL : GREY, lw * 1.4);
  } else {
    // línea media del cuerpo, hombros, cadera y mano–cadera
    ctx.save(); ctx.setLineDash([6 * k, 5 * k]); ctx.lineWidth = Math.max(1, lw * 0.6); ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.beginPath(); ctx.moveTo(S(hip)[0], r.y); ctx.lineTo(S(hip)[0], r.y + r.h); ctx.stroke(); ctx.restore();
    seg(p[11], p[12], ok(p[11], p[12]) ? YEL : GREY, lw * 1.4);
    seg(p[23], p[24], ok(p[23], p[24]) ? '#4CC38A' : GREY, lw * 1.4);
    if (parts.hand != null) seg(hip, p[parts.hand], ok(p[parts.hand]) ? '#ff6b5e' : GREY, lw);
  }
  // puntos
  ctx.shadowBlur = 0;
  for (const i of KEY_POINTS) {
    const q = S(p[i]), good = p[i][2] >= VIS_OK;
    const rad = (editing ? 7 : 4) * Math.max(1, k * 0.9) * (i === sel ? 1.6 : 1);
    ctx.beginPath(); ctx.arc(q[0], q[1], rad, 0, Math.PI * 2);
    ctx.fillStyle = p[i][3] ? '#fff' : good ? YEL : GREY; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(15,20,26,.9)'; ctx.stroke();
  }
  // etiquetas de ángulos en la articulación
  const fs = Math.max(11, 13 * k);
  ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textBaseline = 'middle';
  const label = (at, txt, dub) => {
    const q = S(at), w = ctx.measureText(txt).width + fs * 0.9, h = fs * 1.5, x = q[0] + 8 * k, y = q[1] - 12 * k;
    ctx.fillStyle = dub ? 'rgba(60,66,76,.85)' : 'rgba(15,20,26,.85)';
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y - h / 2, w, h, h / 2); else ctx.rect(x, y - h / 2, w, h); ctx.fill();
    ctx.fillStyle = dub ? '#c0c8d2' : '#fff'; ctx.fillText(txt, x + fs * 0.45, y + 1);
  };
  const f = (key) => values[key] == null ? null : (dubious[key] ? '?' : '') + Math.round(Math.abs(values[key])) + '°';
  if (mode === 'lado') {
    if (f('knee_front')) label(p[parts.front[1]], f('knee_front'), dubious.knee_front);
    if (f('knee_back')) label([p[parts.back[1]][0], p[parts.back[1]][1] + 0.05], f('knee_back'), dubious.knee_back);
    if (f('elbow')) label(p[parts.arm[1]], f('elbow'), dubious.elbow);
    if (f('trunk')) label(mid(sh, hip), 'tronco ' + f('trunk'), dubious.trunk);
  } else {
    if (f('sh_tilt')) label(p[11][0] > p[12][0] ? p[11] : p[12], 'hombros ' + f('sh_tilt'), dubious.sh_tilt);
    if (f('hip_tilt')) label(p[23][0] > p[24][0] ? p[23] : p[24], 'cadera ' + f('hip_tilt'), dubious.hip_tilt);
  }
  ctx.restore();
}
