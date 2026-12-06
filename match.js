// Análisis de partido: un tiro = la piedra desde que se toca hasta que se para, se pierde o cambia el plano.
// Mide sola: cruces con las líneas de hog (rojas o negras), frecuencia de barrido de cada barredor y,
// si la calle está calibrada (cámara fija), trayectoria en metros y velocidad.
// Todo en el dispositivo, sin internet.
import { StoneTracker, grab, sample, STONE_CM, STONE_KH } from './stone.js';

export const HOG_TO_HOG = 21.945;      // m entre las dos líneas de hog
export const TEE_TO_HOG = 6.401;       // m de la línea de tee a la de hog
export const HOUSE_R = 1.829;          // radio de la casa (12 pies)
export const RINGS = [0.152, 0.610, 1.219, 1.829];
export const STONE_R_M = STONE_CM / 200;
const WORK_R = 16, MAX_RATE = 30;

// Puntos de calibración: imagen (0–1) ↔ calle (metros; origen en el botón, y positivo hacia la línea de hog de este lado).
export const CALIB_POINTS = [
  { id: 'left', label: 'el borde izquierdo de la casa sobre la línea de tee', xy: [-HOUSE_R, 0] },
  { id: 'right', label: 'el borde derecho de la casa sobre la línea de tee', xy: [HOUSE_R, 0] },
  { id: 'front', label: 'el borde delantero de la casa sobre la línea central (el lado de la hog)', xy: [0, HOUSE_R] },
  { id: 'hog', label: 'el cruce de la línea central con la línea de hog', xy: [0, TEE_TO_HOG] }
];
// Desplegables idénticos a los de Stats Curling, para que el análisis posterior sea unificado
export const SHOT_TYPES = ['Front (F)', 'Guard (G)', 'Draw (D)', 'Raise (R)', 'Freeze (Z)', 'Wick (W)', 'Take-out (T)', 'Hit and Roll (H)', 'Promotion Take-out (P)', 'Clearing (C)', 'Double Take-out (S)'];
export const ROTATIONS = ['IN TURN (CLOCK)', 'OUT TURN (COUNTER)'];
export const ENDS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Extra'];
export const positionOf = n => (!n ? '' : n <= 2 ? 'Lead' : n <= 4 ? 'Second' : n <= 6 ? 'Third' : 'Skip');

// ---------- Geometría: homografía de 4 puntos ----------
function solve(A, b) {           // Gauss con pivote
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
// H tal que dst ≈ H·src (puntos [x, y])
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}
export const applyH = (H, [x, y]) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
export function invertH(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(v => v / det);
}
// Calibración: { pts: [[x,y] imagen normalizada ×4], aspect: ancho/alto del vídeo } → { H (imagen→calle), Hi }
export function makeCalibration(pts, aspect) {
  const src = pts.map(([x, y]) => [x * aspect, y]);        // misma escala en los dos ejes
  const H = homography(src, CALIB_POINTS.map(p => p.xy));
  if (!H) return null;
  const Hi = invertH(H);
  if (!Hi) return null;
  // comprobación: los puntos tocados deben volver a su sitio y el botón quedar entre los bordes de la casa
  const back = src.map(p => applyH(H, p)), ok = back.every((p, k) => Math.hypot(p[0] - CALIB_POINTS[k].xy[0], p[1] - CALIB_POINTS[k].xy[1]) < 0.05);
  const b = applyH(Hi, [0, 0]); if (!ok || !isFinite(b[0]) || !isFinite(b[1])) return null;
  return { H, Hi, aspect };
}
export const toSheet = (cal, [x, y]) => applyH(cal.H, [x * cal.aspect, y]);
export const toImage = (cal, [X, Y]) => { const [x, y] = applyH(cal.Hi, [X, Y]); return [x / cal.aspect, y]; };

// ---------- Análisis de un tiro ----------
const gray = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
// Huella de un fotograma para detectar cambios de plano: histograma de grises + miniatura de 16×9
function thumbHist(img) {
  const h = new Float32Array(32 + 144), d = img.data, W = img.width, H = img.height, step = Math.max(1, Math.floor(W * H / 4000));
  let n = 0;
  for (let p = 0; p < W * H; p += step) { h[Math.min(31, gray(d, p * 4) >> 3)]++; n++; }
  for (let k = 0; k < 32; k++) h[k] = Math.sqrt(h[k] / n);
  for (let j = 0; j < 9; j++) for (let i = 0; i < 16; i++) { const x = Math.floor((i + 0.5) * W / 16), y = Math.floor((j + 0.5) * H / 9); h[32 + j * 16 + i] = gray(d, (y * W + x) * 4); }
  return h;
}
// Cambio de plano = cambia la distribución de luz Y cambia la imagen (un barrido rápido de cámara cambia lo segundo, no lo primero)
const histDist = (a, b) => {
  let s = 0; for (let k = 0; k < 32; k++) s += a[k] * b[k];
  const hd = Math.sqrt(Math.max(0, 1 - s));
  let pd = 0; for (let k = 32; k < 176; k++) pd += Math.abs(a[k] - b[k]); pd /= 144;
  return pd > 30 ? hd : 0;
};

// Líneas horizontales gruesas (rojas u oscuras): se buscan en 6 franjas a lo ancho de la imagen y vale con verlas
// en dos franjas (así da igual que un jugador o un barredor tape parte de la línea, o que la línea esté algo inclinada).
// Devuelve [[y en la columna de la piedra, grosor]] en px de trabajo.
export function findLines(img, cx, r) {
  const W = img.width, H = img.height, d = img.data, NS = 6, sw = Math.floor(W / NS);
  const lumAt = (x, y) => gray(d, (y * W + x) * 4);
  const segs = [];
  for (let s = 0; s < NS; s++) {
    const a = s * sw, b = s === NS - 1 ? W : a + sw;
    const frac = new Float32Array(H);
    for (let y = 8; y < H - 8; y++) {
      let c = 0, n = 0;
      for (let x = a; x < b; x += 2) {
        if (Math.abs(x - cx) < 1.4 * r) continue;              // la propia piedra
        n++;
        const i = (y * W + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2];
        if (R > 90 && R > 1.35 * G && R > 1.35 * B) { c++; continue; }
        const v = Math.max(R, G, B);
        if (v - Math.min(R, G, B) < 70) { const up = lumAt(x, y - 8), dn = lumAt(x, y + 8), me = gray(d, i); if (up > 110 && dn > 110 && me < 0.7 * up && me < 0.7 * dn) c++; }
      }
      frac[y] = n ? c / n : 0;
    }
    let y0 = -1;
    for (let y = 0; y <= H; y++) {
      const on = y < H && frac[y] > 0.5;
      if (on && y0 < 0) y0 = y;
      if (!on && y0 >= 0) { const t = y - y0; if (t >= Math.max(1.5, 0.06 * 2 * r) && t <= 0.7 * 2 * r) segs.push({ x: (a + b) / 2, y: (y0 + y - 1) / 2, t }); y0 = -1; }
    }
  }
  // agrupar tramos de franjas distintas que forman la misma línea
  const used = new Array(segs.length).fill(false), out = [];
  segs.sort((p, q) => p.x - q.x);
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const g = [segs[i]]; used[i] = true;
    for (let j = i + 1; j < segs.length; j++) {
      if (used[j] || g.some(q => q.x === segs[j].x)) continue;
      const last = g[g.length - 1];
      if (Math.abs(segs[j].y - last.y) < 0.08 * H * (segs[j].x - last.x) / W + 0.6 * r) { g.push(segs[j]); used[j] = true; }
    }
    if (g.length < 2) continue;
    // recta por mínimos cuadrados y su altura en la columna de la piedra
    const mx = g.reduce((a, q) => a + q.x, 0) / g.length, my = g.reduce((a, q) => a + q.y, 0) / g.length;
    let num = 0, den = 0; g.forEach(q => { num += (q.x - mx) * (q.y - my); den += (q.x - mx) ** 2; });
    const slope = den ? num / den : 0;
    out.push([my + slope * (cx - mx), g.reduce((a, q) => a + q.t, 0) / g.length]);
  }
  return out;
}

// Tira de color pegada al granito: fracción de píxeles de ese color dentro de la piedra (para contar vueltas)
export const TAPES = {
  verde: { label: 'Verde', h: [80, 165] },
  naranja: { label: 'Naranja', h: [12, 38] },
  rosa: { label: 'Rosa o fucsia', h: [295, 345] },
  amarillo: { label: 'Amarilla', h: [38, 72] }
};
export function tapeFraction(img, cx, cy, r, tape) {
  const T = TAPES[tape]; if (!T) return 0;
  const W = img.width, H = img.height, d = img.data;
  let c = 0, n = 0;
  for (let y = Math.max(0, Math.floor(cy - r * STONE_KH)); y <= Math.min(H - 1, Math.ceil(cy + r * STONE_KH)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
      const ex = (x - cx) / r, ey = (y - cy) / (r * STONE_KH); if (ex * ex + ey * ey > 1) continue;
      n++;
      const i = (y * W + x) * 4, R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), dl = mx - mn;
      if (mx < 0.3 || dl / (mx || 1) < 0.4) continue;
      let h = mx === R ? 60 * (((G - B) / dl) % 6) : mx === G ? 60 * ((B - R) / dl + 2) : 60 * ((R - G) / dl + 4); if (h < 0) h += 360;
      if (h >= T.h[0] && h <= T.h[1]) c++;
    }
  }
  return n ? c / n : 0;
}
// Vueltas: cada vez que la tira aparece de frente cuenta una. Devuelve { total, times[] (ms de cada aparición) }
export function countRotations(times, sig) {
  const v = sig.map((x, i) => (x == null ? null : x));
  const ok = v.filter(x => x != null);
  if (ok.length < 10) return null;
  const sm = v.map((x, i) => { if (x == null) return null; let s = 0, c = 0; for (let j = i - 1; j <= i + 1; j++) if (v[j] != null) { s += v[j]; c++; } return s / c; });
  const vals = sm.filter(x => x != null), mx = Math.max(...vals), mn = Math.min(...vals);
  if (mx < 0.02 || mx - mn < 0.015) return { total: 0, times: [], rps: 0, est: 0 };
  const hi = Math.max(0.012, mn + 0.3 * (mx - mn)), lo = mn + 0.12 * (mx - mn), out = [];
  let on = false, last = -1e9;
  sm.forEach((x, i) => {
    if (x == null) return;
    if (!on && x > hi && times[i] - last > 150) { on = true; out.push(times[i]); last = times[i]; }
    else if (on && x < lo) on = false;
  });
  // vueltas completas = veces que la tira vuelve a aparecer; ritmo = vueltas por segundo; estimación en todo el tramo seguido
  const full = Math.max(0, out.length - 1);
  const rps = full ? full / ((out[out.length - 1] - out[0]) / 1000) : 0;
  const span = (times[times.length - 1] - times[0]) / 1000;
  return { total: full, times: out, rps, est: rps * span };
}

// Movimiento lateral de las escobas a cada lado de la piedra (búsqueda por bloques entre dos fotogramas).
const HALF = 6 * WORK_R, BS = 8, SR = 12;
function grayCrop(img, cx, cy, r) {
  const s = WORK_R / r, N = 2 * HALF, out = new Float32Array(N * N), W = img.width, H = img.height, d = img.data;
  for (let j = 0; j < N; j++) {
    const sy = Math.min(H - 1, Math.max(0, Math.round(cy + (j - HALF) / s)));
    for (let i = 0; i < N; i++) { const sx = Math.min(W - 1, Math.max(0, Math.round(cx + (i - HALF) / s))); out[j * N + i] = gray(d, (sy * W + sx) * 4); }
  }
  return out;
}
export function sweepMotion(prevCrop, crop) {
  const N = 2 * HALF, res = [];
  for (let by = SR; by < N - SR - BS; by += BS) for (let bx = SR; bx < N - SR - BS; bx += BS) {
    let m = 0, m2 = 0;
    for (let j = 0; j < BS; j++) for (let i = 0; i < BS; i++) { const v = crop[(by + j) * N + bx + i]; m += v; m2 += v * v; }
    m /= BS * BS; if (m2 / (BS * BS) - m * m < 144) continue;       // sin textura (hielo liso)
    const ex = (bx + BS / 2 - HALF) / WORK_R, ey = (by + BS / 2 - HALF) / WORK_R;
    if ((ex / 1.3) ** 2 + ey ** 2 < 1) continue;                      // la propia piedra
    let best = 1e18, bdx = 0;
    for (let dy = -SR; dy <= SR; dy += 2) for (let dx = -SR; dx <= SR; dx++) {
      let sad = 0;
      for (let j = 0; j < BS && sad < best; j++) { const o = (by + dy + j) * N + bx + dx, q = (by + j) * N + bx; for (let i = 0; i < BS; i++) sad += Math.abs(prevCrop[o + i] - crop[q + i]); }
      if (sad < best) { best = sad; bdx = dx; }
    }
    res.push([ex, -bdx, ey]);
  }
  if (res.length < 5) return { izq: 0, der: 0, pi: null, pd: null };
  const med = res.map(r => r[1]).sort((a, b) => a - b)[res.length >> 1];
  const moving = f => res.filter(r => f(r[0]) && Math.abs(r[1] - med) >= 2);
  const side = f => { const v = moving(f).map(r => r[1] - med); return v.length >= 2 ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  // dónde está la escoba de cada lado: centro de los bloques que se mueven (en radios de piedra respecto a su centro)
  const pos = f => { const v = moving(f); return v.length >= 2 ? [v.reduce((a, r) => a + r[0], 0) / v.length, v.reduce((a, r) => a + r[2], 0) / v.length] : null; };
  return { izq: side(x => x < 0), der: side(x => x >= 0), pi: pos(x => x < 0), pd: pos(x => x >= 0) };
}

/**
 * Analiza un tiro desde la semilla { t, x, y, r } (normalizado; r = fracción del ancho) hacia delante.
 * opts: { fps, fixed (cámara fija: termina al pararse la piedra), maxSec, signal, onProgress, stopRef }
 * Devuelve { rate, w, h, t0, times[ms], pts[[x,y,r,score]|null], lines[[[y,grosor]...]], sweep {izq[], der[]}, end }
 */
export async function analyzeShot(blob, seed, { fps = 30, fixed = false, maxSec = 40, signal, onProgress, stopRef, tape = null } = {}) {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('No puedo abrir el vídeo.')); });
    const dur = v.duration, VW = v.videoWidth, VH = v.videoHeight;
    const S = Math.min(1, WORK_R / Math.max(2, seed.r * VW));
    const cv = document.createElement('canvas'); cv.width = Math.max(16, Math.round(VW * S)); cv.height = Math.max(16, Math.round(VH * S));
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const W = cv.width, H = cv.height;
    const rate = Math.min(fps || 30, MAX_RATE), step = 1 / rate;
    const seekTo = t => new Promise(res => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = t; });
    const tEnd = Math.min(dur - 0.001, seed.t + maxSec);
    const out = { rate, w: VW, h: VH, t0: seed.t, times: [], pts: [], lines: [], sweep: { izq: [], der: [] }, brooms: { izq: [], der: [] }, tape: tape ? [] : null, tapeColor: tape, end: 'fin del vídeo' };
    await seekTo(seed.t);
    let img = grab(v, cv, ctx);
    const tk = new StoneTracker(img, seed.x * W, seed.y * H, seed.r * W);
    let hist = thumbHist(img), prevImg = img, still = 0;
    const push = (t, p, lines, sw, tp = null) => { out.times.push(Math.round(t * 1000)); out.pts.push(p); out.lines.push(lines); out.sweep.izq.push(sw.izq); out.sweep.der.push(sw.der); out.brooms.izq.push(sw.pi || null); out.brooms.der.push(sw.pd || null); if (out.tape) out.tape.push(tp); };
    push(seed.t, [tk.cx / W, tk.cy / H, tk.r / W, 1], findLines(img, tk.cx, tk.r).map(([y, th]) => [y / H, th / H]), { izq: 0, der: 0 }, tape ? tapeFraction(img, tk.cx, tk.cy, tk.r, tape) : null);
    const n = Math.max(1, Math.floor((tEnd - seed.t) * rate));
    for (let k = 1; k <= n; k++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      if (stopRef?.stop) { out.end = 'terminado a mano'; break; }
      const t = seed.t + k * step;
      await seekTo(t);
      img = grab(v, cv, ctx);
      const h2 = thumbHist(img);
      if (histDist(hist, h2) > 0.35) { out.end = 'cambio de plano'; break; }
      hist = h2;
      const pcx = tk.cx, pcy = tk.cy;
      const res = tk.step(img);
      if (res.out) { out.end = 'la piedra sale de la imagen'; break; }
      if (res.lost) {
        push(t, null, [], { izq: 0, der: 0 });
        if (tk.lost > 6) { out.end = 'piedra perdida'; break; }
      } else {
        const sw = sweepMotion(grayCrop(prevImg, res.cx, res.cy, res.r), grayCrop(img, res.cx, res.cy, res.r));
        push(t, [res.cx / W, res.cy / H, res.r / W, Math.round(res.score * 100) / 100], findLines(img, res.cx, res.r).map(([y, th]) => [y / H, th / H]), sw, tape ? tapeFraction(img, res.cx, res.cy, res.r, tape) : null);
        // cámara fija: si la piedra no se mueve durante 1,5 s, se ha parado
        still = Math.hypot(res.cx - pcx, res.cy - pcy) < 0.04 * res.r ? still + 1 : 0;
        if (fixed && still > rate * 1.5 && k > rate * 2) { out.end = 'piedra parada'; break; }
      }
      prevImg = img;
      if (k % 3 === 0) { onProgress?.(k / n, `Analizando el tiro… ${Math.round(k / n * 100)} %`); await new Promise(r => setTimeout(r, 0)); }
    }
    // se quitan los fotogramas perdidos del final
    while (out.pts.length > 1 && !out.pts[out.pts.length - 1]) { for (const a of [out.times, out.pts, out.lines, out.sweep.izq, out.sweep.der, out.brooms.izq, out.brooms.der, ...(out.tape ? [out.tape] : [])]) a.pop(); }
    return out;
  } finally {
    v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url);
  }
}

// ---------- Resultados (funciones puras) ----------
// Cruces con líneas de hog: sigue cada línea de fotograma en fotograma y busca cuándo la piedra pasa de un lado al otro.
export function hogCrossings(shot) {
  const { times, pts, lines } = shot, tracks = [];
  for (let i = 0; i < times.length; i++) {
    const p = pts[i]; if (!p) continue;
    for (const [y, th] of lines[i] || []) {
      let best = null;
      for (const tr of tracks) {
        const last = tr.pts[tr.pts.length - 1], gap = i - last.i;
        if (gap > 0 && gap <= 15 && Math.abs(last.y + (tr.v || 0) * gap - y) < 0.03 + 0.004 * gap) { best = tr; break; }
      }
      if (!best) { best = { pts: [] }; tracks.push(best); }
      if (best.pts.length) { const l = best.pts[best.pts.length - 1]; best.v = 0.7 * (best.v || 0) + 0.3 * (y - l.y) / (i - l.i); }
      best.pts.push({ i, y, d: p[1] - y, th: th / (2 * p[2] * shot.w / shot.h) });   // grosor relativo al diámetro de la piedra
    }
  }
  const rate = shot.rate || 30, cr = [];
  for (const tr of tracks) {
    const P = tr.pts; if (P.length < 4) continue;
    const thick = P.map(q => q.th).sort((a, b) => a - b)[P.length >> 1];
    let found = false;
    for (let k = 0; k < P.length - 1; k++) {
      if (Math.sign(P[k].d) !== Math.sign(P[k + 1].d) && P[k + 1].i - P[k].i <= rate * 1.2) {
        const f = Math.abs(P[k].d) / (Math.abs(P[k].d) + Math.abs(P[k + 1].d));
        const t = times[P[k].i] + (times[P[k + 1].i] - times[P[k].i]) * f;
        cr.push({ t, mode: P[k + 1].i - P[k].i <= 2 ? 'visto' : 'interpolado', thick }); found = true; break;
      }
    }
    if (found) continue;
    // la línea desaparece tapada justo antes de cruzar: se extrapola si iba derecha hacia la piedra
    const last = P.slice(-10), r0 = pts[last[last.length - 1].i]?.[2] || 0.02;
    if (last.length >= 5 && Math.abs(last[last.length - 1].d) < 6 * r0 * (shot.w / shot.h)) {
      const xs = last.map(q => q.i), ys = last.map(q => q.d), mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
      let num = 0, den = 0; xs.forEach((x, j) => { num += (x - mx) * (ys[j] - my); den += (x - mx) ** 2; });
      const a = den ? num / den : 0, i0 = a ? mx - my / a : -1, li = xs[xs.length - 1];
      if (a && i0 > li && i0 <= li + rate) cr.push({ t: times[li] + (i0 - li) * 1000 / rate, mode: 'extrapolado', thick });
    }
  }
  cr.sort((a, b) => a.t - b.t);
  return cr.filter((c, k) => k === 0 || c.t - cr[k - 1].t > 1000);
}

// Frecuencia de barrido en ventanas de 2 s: [{ t (ms), f (ciclos/s) }] con las ventanas fiables de cada lado.
export function sweepFrequency(shot) {
  const rate = shot.rate || 30, W = Math.round(rate * 2), stepN = Math.max(1, Math.round(rate / 3)), out = {};
  for (const side of ['izq', 'der']) {
    const a = shot.sweep[side], res = [];
    for (let s = 0; s + W <= a.length; s += stepN) {
      const seg = a.slice(s, s + W), m = seg.reduce((x, y) => x + y, 0) / W;
      const z = seg.map(x => x - m), sd = Math.sqrt(z.reduce((x, y) => x + y * y, 0) / W);
      if (sd < 0.3) continue;
      // espectro con ventana de Hann y resolución ×4
      const N = 4 * W; let bestF = 0, bestP = 0, sumP = 0, cnt = 0;
      for (let k = 1; k < N / 2; k++) {
        const f = k * rate / N; if (f < 1.5 || f > 7) continue;
        let re = 0, im = 0;
        for (let j = 0; j < W; j++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / (W - 1)), ang = 2 * Math.PI * k * j / N; re += z[j] * w * Math.cos(ang); im -= z[j] * w * Math.sin(ang); }
        const P = Math.hypot(re, im); sumP += P * P; cnt++;
        if (P > bestP) { bestP = P; bestF = f; }
      }
      const q = bestP / (Math.sqrt(sumP / cnt) + 1e-9);
      if (q > 2.2 && bestF >= 2.2 && bestF <= 6.5) res.push({ t: shot.times[s + (W >> 1)], f: bestF });
    }
    // se quitan las ventanas que no encajan con el ritmo habitual de ese barredor (ruido)
    const med = res.length ? res.map(x => x.f).sort((a, b) => a - b)[res.length >> 1] : 0;
    out[side] = res.filter(x => Math.abs(x.f - med) <= 0.3 * med);
  }
  return out;
}

const smooth = (a, k = 2) => a.map((v, i) => { if (v == null) return null; let s = 0, c = 0; for (let j = i - k; j <= i + k; j++) if (a[j] != null) { s += a[j]; c++; } return s / c; });
// Trayectoria en la calle (m) y velocidad (m/s) si hay calibración.
export function sheetTrack(shot, cal) {
  if (!cal) return null;
  const P = shot.pts.map(p => (p ? toSheet(cal, [p[0], p[1]]) : null));
  const sp = P.map((p, i) => {
    const a = P[i - 3], b = P[i + 3];
    if (!p || !a || !b) return null;
    return Math.hypot(b[0] - a[0], b[1] - a[1]) / ((shot.times[i + 3] - shot.times[i - 3]) / 1000);
  });
  return { P, speed: smooth(sp, 3) };
}

// Velocidad (m/s) por ajuste lineal de la posición en ±win ms alrededor de tc: más estable que fotograma a fotograma
export function fitSpeed(times, P, tc, win = 400) {
  const idx = times.map((t, i) => (P[i] && Math.abs(t - tc) <= win ? i : -1)).filter(i => i >= 0);
  if (idx.length < 4) return null;
  const T = idx.map(i => times[i] / 1000), mt = T.reduce((a, b) => a + b) / T.length;
  const slope = c => { const V = idx.map(i => P[i][c]), mv = V.reduce((a, b) => a + b) / V.length; let n = 0, d = 0; T.forEach((t, j) => { n += (t - mt) * (V[j] - mv); d += (t - mt) ** 2; }); return d ? n / d : 0; };
  return Math.hypot(slope(0), slope(1));
}

// Resumen de un tiro para la ficha y el CSV
export function summarize(shot, cal) {
  const cr = hogCrossings(shot);
  let hog = null;
  for (let a = 0; a < cr.length && !hog; a++) for (let b = a + 1; b < cr.length; b++) { const dt = (cr[b].t - cr[a].t) / 1000; if (dt >= 8 && dt <= 25) { hog = { t1: cr[a].t, t2: cr[b].t, dt, v: HOG_TO_HOG / dt }; break; } }
  const sw = sweepFrequency(shot), stepS = 1 / 3;
  const side = l => l.length ? { secs: Math.round(l.length * stepS * 10) / 10, mean: l.reduce((a, b) => a + b.f, 0) / l.length, max: Math.max(...l.map(x => x.f)) } : null;
  const tracked = shot.pts.filter(Boolean).length;
  // rotación con la tira de color
  let rot = null;
  if (shot.tape) {
    rot = countRotations(shot.times, shot.tape);
    if (rot && hog && rot.rps) rot.betweenHogs = rot.rps * hog.dt;
  }
  // escobas: distancia media de la escoba a la piedra mientras barren (en cm, orientativa)
  const brooms = {};
  for (const sd of ['izq', 'der']) {
    const P = (shot.brooms?.[sd] || []), win = sw[sd].map(x => x.t);
    const d = P.map((p, i) => (p && win.some(t => Math.abs(t - shot.times[i]) <= 1000) ? Math.hypot(p[0], p[1] / STONE_KH) * STONE_R_M * 100 : null)).filter(x => x != null).sort((a, b) => a - b);
    brooms[sd] = d.length >= 5 ? Math.round(d[d.length >> 1]) : null;
  }
  const res = {
    rot, brooms,
    duration: (shot.times[shot.times.length - 1] - shot.times[0]) / 1000,
    tracked: shot.pts.length ? Math.round(tracked / shot.pts.length * 100) : 0,
    crossings: cr, hog, sweep: sw, izq: side(sw.izq), der: side(sw.der), end: shot.end
  };
  const st = sheetTrack(shot, cal);
  if (st) {
    const valid = st.P.map((p, i) => (p ? i : -1)).filter(i => i >= 0);
    const last = st.P[valid[valid.length - 1]];
    res.final = last ? { x: last[0], y: last[1], dist: Math.hypot(last[0], last[1]) } : null;
    res.inHouse = res.final ? res.final.dist <= HOUSE_R + STONE_R_M : false;
    // velocidad al cruzar la línea de hog de este lado (y = 6,401 m)
    for (let k = 1; k < valid.length; k++) {
      const a = st.P[valid[k - 1]], b = st.P[valid[k]];
      if ((a[1] - TEE_TO_HOG) * (b[1] - TEE_TO_HOG) <= 0 && a[1] !== b[1]) {
        const f = (TEE_TO_HOG - a[1]) / (b[1] - a[1]);
        const tc = shot.times[valid[k - 1]] + f * (shot.times[valid[k]] - shot.times[valid[k - 1]]);
        res.hogLocal = { t: tc, v: fitSpeed(shot.times, st.P, tc, 400) };
        break;
      }
    }
    // back line (y = −1,829 m) → hog (y = 6,401 m): cámara fija detrás de la casa del lanzador
    const cross = Y => {
      for (let k = 1; k < valid.length; k++) {
        const a = st.P[valid[k - 1]], b = st.P[valid[k]];
        if ((a[1] - Y) * (b[1] - Y) <= 0 && a[1] !== b[1]) { const f = (Y - a[1]) / (b[1] - a[1]); return shot.times[valid[k - 1]] + f * (shot.times[valid[k]] - shot.times[valid[k - 1]]); }
      }
      return null;
    };
    const tb = cross(-HOUSE_R), th = res.hogLocal?.t ?? null;
    if (tb != null && th != null && th > tb) res.backHog = { t1: tb, t2: th, dt: (th - tb) / 1000 };
    res.direction = valid.length > 1 && st.P[valid[valid.length - 1]][1] > st.P[valid[0]][1] ? 'se aleja' : 'se acerca';
    const sp = st.speed.filter(v => v != null);
    res.vmax = sp.length ? Math.max(...sp) : null;
  }
  return res;
}

// ---------- Cambios de plano en todo el vídeo (retransmisiones) ----------
export async function findCuts(blob, { signal, onProgress, rate = 6 } = {}) {
  const url = URL.createObjectURL(blob), v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('No puedo abrir el vídeo.')); });
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = Math.max(8, Math.round(64 * v.videoHeight / v.videoWidth));
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const seekTo = t => new Promise(res => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = t; });
    const n = Math.floor(v.duration * rate), cuts = [];
    let prev = null;
    for (let i = 0; i < n; i++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      await seekTo(i / rate);
      const h = thumbHist(grab(v, cv, ctx));
      if (prev && histDist(prev, h) > 0.35 && (!cuts.length || i / rate - cuts[cuts.length - 1] > 1)) cuts.push(Math.round(i / rate * 1000) / 1000);
      prev = h;
      if (i % 10 === 0) { onProgress?.(i / n, `Buscando cambios de plano… ${Math.round(i / n * 100)} %`); await new Promise(r => setTimeout(r, 0)); }
    }
    return cuts;
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}

// ---------- Dibujo ----------
export function drawShot(ctx, o, shot, t, { trail = true, active = true } = {}) {
  if (!shot) return;
  const r = o.rect, k = r.w / 400, S = p => [r.x + p[0] * r.w, r.y + p[1] * r.h];
  const ms = t * 1000;
  let i = -1;
  for (let j = 0; j < shot.times.length; j++) { if (shot.times[j] <= ms + 20) i = j; else break; }
  if (i < 0 || ms > shot.times[shot.times.length - 1] + 1500) return;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 2 * k;
  if (trail) {
    ctx.strokeStyle = '#ff6b5e'; ctx.lineWidth = Math.max(2, 2.5 * k); ctx.beginPath(); let pen = false;
    for (let j = 0; j <= i; j++) { const p = shot.pts[j]; if (!p) { pen = false; continue; } const q = S(p); pen ? ctx.lineTo(...q) : ctx.moveTo(...q); pen = true; }
    ctx.stroke();
  }
  const p = shot.pts[i];
  if (p) {
    const q = S(p), rx = p[2] * r.w;
    ctx.strokeStyle = active ? '#FFD618' : 'rgba(255,214,24,.6)'; ctx.lineWidth = Math.max(2, 2.5 * k);
    ctx.beginPath(); ctx.ellipse(q[0], q[1], rx * 1.15, rx * STONE_KH * 1.15, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}
// Líneas de la calle calibrada encima del vídeo, para comprobar la calibración
export function drawSheet(ctx, o, cal) {
  if (!cal) return;
  const r = o.rect, S = ([X, Y]) => { const [x, y] = toImage(cal, [X, Y]); return [r.x + x * r.w, r.y + y * r.h]; };
  ctx.save(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(91,157,255,.9)'; ctx.setLineDash([6, 4]);
  for (const R of RINGS) { ctx.beginPath(); for (let a = 0; a <= 64; a++) { const q = S([R * Math.cos(a / 32 * Math.PI), R * Math.sin(a / 32 * Math.PI)]); a ? ctx.lineTo(...q) : ctx.moveTo(...q); } ctx.stroke(); }
  const seg = (a, b) => { ctx.beginPath(); ctx.moveTo(...S(a)); ctx.lineTo(...S(b)); ctx.stroke(); };
  seg([-2.4, 0], [2.4, 0]); seg([0, -1.83], [0, TEE_TO_HOG + 0.5]); ctx.strokeStyle = 'rgba(255,107,94,.95)'; seg([-2.4, TEE_TO_HOG], [2.4, TEE_TO_HOG]);
  ctx.restore();
}
