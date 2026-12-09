// Piedra y barrido: la cámara siempre en el hack contrario, sobre la línea central, mirando hacia quien lanza.
// Con las medidas oficiales de la pista y una calibración de 6 puntos, cada píxel se convierte en metros de pista.
// Se toca la piedra al soltarla y la app la sigue con un zoom virtual (recorte del vídeo original que la mantiene
// siempre al mismo tamaño), mide la distancia a la línea central, hog a hog, fuerza, dónde se para, las vueltas
// con la tira de color y, si hay barredores, el barrido. Todo en el dispositivo, sin internet.
import { matchTemplate, sample, STONE_KH } from './stone.js';
import { applyH, invertH, toSheet, toImage, sweepFrequency, countRotations, RINGS } from './match.js';

// ---------- Medidas oficiales (m). Ejes: X lateral (+ a la derecha de la imagen), Y a lo largo de la pista
// (0 = tee de la casa cercana a la cámara, + hacia quien lanza) ----------
export const PISTA = {
  HOUSE_R: 1.829, HOG_NEAR: 6.401, HOG_FAR: 28.346, TEE_FAR: 34.747,
  BACK_NEAR: -1.829, BACK_FAR: 36.576, HACK_CAM: -3.658, HACK_FAR: 38.405, HALF_W: 2.375
};
export const HOG_TO_HOG = PISTA.HOG_FAR - PISTA.HOG_NEAR;       // 21,945 m
export const STONE_R = 0.1455;                                   // radio de la piedra (m)
const CENTER_H = 0.06;                                           // altura del centro del granito sobre el hielo (m)
const WR = 20;                                                   // radio de la piedra en el recorte de trabajo (px)
const HX = 8, HY = 6;                                            // tamaño del recorte en radios de piedra (medio ancho, medio alto)
const KH = STONE_KH, MIN_SCORE = 0.45;

export const CALIB6 = [
  { id: 'nl', label: 'el borde izquierdo de la casa cercana, sobre su línea de tee (el de la izquierda en la imagen)', xy: [-PISTA.HOUSE_R, 0] },
  { id: 'nr', label: 'el borde derecho de la casa cercana, sobre su línea de tee', xy: [PISTA.HOUSE_R, 0] },
  { id: 'hn', label: 'el cruce de la línea central con la hog cercana', xy: [0, PISTA.HOG_NEAR] },
  { id: 'hf', label: 'el cruce de la línea central con la hog lejana (la del lado de quien lanza)', xy: [0, PISTA.HOG_FAR] },
  { id: 'fl', label: 'el borde izquierdo de la casa lejana, sobre su línea de tee', xy: [-PISTA.HOUSE_R, PISTA.TEE_FAR] },
  { id: 'fr', label: 'el borde derecho de la casa lejana, sobre su línea de tee', xy: [PISTA.HOUSE_R, PISTA.TEE_FAR] }
];

// ---------- Calibración: homografía por mínimos cuadrados con N puntos (normalizada) ----------
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
function normT(P) {
  const mx = P.reduce((a, p) => a + p[0], 0) / P.length, my = P.reduce((a, p) => a + p[1], 0) / P.length;
  const d = P.reduce((a, p) => a + Math.hypot(p[0] - mx, p[1] - my), 0) / P.length || 1, s = Math.SQRT2 / d;
  return [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1];
}
const mul = (A, B) => { const C = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]; return C; };
export function homographyLS(src, dst) {
  const Ts = normT(src), Td = normT(dst), s = src.map(p => applyH(Ts, p)), d = dst.map(p => applyH(Td, p));
  const ATA = Array.from({ length: 8 }, () => new Array(8).fill(0)), ATb = new Array(8).fill(0);
  const add = (row, b) => { for (let i = 0; i < 8; i++) { ATb[i] += row[i] * b; for (let j = 0; j < 8; j++) ATA[i][j] += row[i] * row[j]; } };
  for (let i = 0; i < s.length; i++) {
    const [x, y] = s[i], [u, v] = d[i];
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solve(ATA, ATb); if (!h) return null;
  const Hn = [...h, 1], Tdi = invertH(Td); if (!Tdi) return null;
  const H = mul(Tdi, mul(Hn, Ts));
  return H.map(v => v / H[8]);
}
/** pts: 6 puntos [x,y] normalizados (0–1) en el orden de CALIB6; aspect = ancho/alto del vídeo. */
export function makeCalib6(pts, aspect) {
  if (!pts || pts.length !== CALIB6.length) return null;
  const src = pts.map(([x, y]) => [x * aspect, y]);
  const H = homographyLS(src, CALIB6.map(p => p.xy));
  if (!H) return null;
  const Hi = invertH(H); if (!Hi) return null;
  const errs = src.map((p, k) => { const q = applyH(H, p); return Math.hypot(q[0] - CALIB6[k].xy[0], q[1] - CALIB6[k].xy[1]); });
  if (errs.some(e => !isFinite(e))) return null;
  const cal = { H, Hi, aspect, errs, err: Math.max(...errs) };
  // comprobaciones de sentido: la casa cercana abajo en la imagen, la lejana arriba
  const yn = toImage(cal, [0, 0])[1], yf = toImage(cal, [0, PISTA.TEE_FAR])[1];
  if (!(yn > yf) || cal.err > 0.8) return null;
  return cal;
}

// ---------- Geometría de la piedra en la imagen ----------
// Radio de la piedra (fracción del ancho del vídeo) si su centro está en (X, Y) de la pista
export function radiusAt(cal, X, Y) {
  const a = toImage(cal, [X - STONE_R, Y]), b = toImage(cal, [X + STONE_R, Y]);
  return Math.hypot(b[0] - a[0], (b[1] - a[1]) / cal.aspect) / 2;
}
// Punto de la pista bajo el centro de la piedra. p = [x, y, r] (normalizado; r en fracción del ancho).
// El centro del granito está a unos 6 cm del hielo: se baja esa altura en la imagen antes de pasar a la pista.
export function groundOf(cal, p) {
  if (!p) return null;
  return toSheet(cal, [p[0], p[1] + (CENTER_H / STONE_R) * p[2] * cal.aspect]);
}
const imageOfGround = (cal, X, Y) => {
  const r = radiusAt(cal, X, Y), [x, y] = toImage(cal, [X, Y]);
  return [x, y - (CENTER_H / STONE_R) * r * cal.aspect, r];
};

// ---------- Tira de color (banda de golpeo) ----------
// Colores de cinta que se pueden elegir. Conviene que no coincida con el color del asa.
export const TAPE_COLORS = {
  amarillo: { label: 'Amarillo', name: 'tira amarilla', hue: [38, 72], css: '#FFD618' },
  verde: { label: 'Verde', name: 'tira verde', hue: [80, 165], css: '#2BB24C' },
  azul: { label: 'Azul', name: 'tira azul', hue: [190, 250], css: '#3B82F6' },
  rosa: { label: 'Rosa / fucsia', name: 'tira rosa', hue: [295, 345], css: '#E64B9A' },
  naranja: { label: 'Naranja', name: 'tira naranja', hue: [12, 36], css: '#F07F13' }
};
export const tapeOf = c => TAPE_COLORS[c] || TAPE_COLORS.amarillo;
// Fracción de píxeles del color de la tira en la mitad baja del granito: la cara que mira a la cámara.
// El asa va por encima del centro, así que queda casi toda fuera de esta franja.
function tapeFraction(img, cx, cy, r, hue = [38, 72]) {
  const W = img.width, H = img.height, d = img.data;
  let c = 0, n = 0;
  for (let y = Math.max(0, Math.floor(cy - 0.05 * r)); y <= Math.min(H - 1, Math.ceil(cy + 0.45 * r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
      const ex = (x - cx) / r; if (Math.abs(ex) > 0.95) continue;
      n++;
      const i = (y * W + x) * 4, R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), dl = mx - mn;
      if (mx < 0.3 || dl / (mx || 1) < 0.35) continue;
      let h = mx === R ? 60 * (((G - B) / dl) % 6) : mx === G ? 60 * ((B - R) / dl + 2) : 60 * ((R - G) / dl + 4); if (h < 0) h += 360;
      if (h >= hue[0] && h <= hue[1]) c++;
    }
  }
  return n ? c / n : 0;
}
// Quita lo que no cambia con la vuelta (un asa del mismo color, reflejos fijos): se resta el mínimo de los ~10 s de alrededor.
export function detrendTape(times, sig, win = 5000) {
  return sig.map((x, i) => {
    if (x == null) return null;
    let mn = x;
    for (let j = i - 1; j >= 0 && times[i] - times[j] <= win; j--) if (sig[j] != null && sig[j] < mn) mn = sig[j];
    for (let j = i + 1; j < sig.length && times[j] - times[i] <= win; j++) if (sig[j] != null && sig[j] < mn) mn = sig[j];
    return x - mn;
  });
}

// ---------- Escobas: misma lógica que en Partido, sobre el recorte centrado en la piedra ----------
const GW = 16, GHALF = 6 * GW;
const gray = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
function grayCrop(img, cx, cy, r) {
  const s = GW / r, N = 2 * GHALF, out = new Float32Array(N * N), W = img.width, H = img.height, d = img.data;
  for (let j = 0; j < N; j++) {
    const sy = Math.min(H - 1, Math.max(0, Math.round(cy + (j - GHALF) / s)));
    for (let i = 0; i < N; i++) { const sx = Math.min(W - 1, Math.max(0, Math.round(cx + (i - GHALF) / s))); out[j * N + i] = gray(d, (sy * W + sx) * 4); }
  }
  return out;
}

// Movimiento lateral a cada lado de la piedra entre dos recortes centrados en ella (búsqueda por bloques).
// La frecuencia sale de todo lo que se mueve (escoba, palo y brazos); la posición de la escoba, solo de lo que se
// mueve sobre el hielo por delante de la piedra (más abajo en la imagen).
const BS = 8, SR = 12;
function sweepMotion(prev, cur) {
  const N = 2 * GHALF, res = [];
  for (let by = SR; by < N - SR - BS; by += BS) for (let bx = SR; bx < N - SR - BS; bx += BS) {
    let m = 0, m2 = 0;
    for (let j = 0; j < BS; j++) for (let i = 0; i < BS; i++) { const v = cur[(by + j) * N + bx + i]; m += v; m2 += v * v; }
    m /= BS * BS; if (m2 / (BS * BS) - m * m < 144) continue;
    const ex = (bx + BS / 2 - GHALF) / GW, ey = (by + BS / 2 - GHALF) / GW;
    if ((ex / 1.2) ** 2 + ((ey + 0.2) / 0.9) ** 2 < 1) continue;          // la propia piedra
    let best = 1e18, bdx = 0;
    for (let dy = -SR; dy <= SR; dy += 2) for (let dx = -SR; dx <= SR; dx++) {
      let sad = 0;
      for (let j = 0; j < BS && sad < best; j++) { const o = (by + dy + j) * N + bx + dx, q = (by + j) * N + bx; for (let i = 0; i < BS; i++) sad += Math.abs(prev[o + i] - cur[q + i]); }
      if (sad < best) { best = sad; bdx = dx; }
    }
    res.push([ex, -bdx, ey]);
  }
  if (res.length < 5) return { izq: 0, der: 0, pi: null, pd: null };
  const med = res.map(r => r[1]).sort((a, b) => a - b)[res.length >> 1];
  const moving = f => res.filter(r => f(r[0]) && Math.abs(r[1] - med) >= 2);
  const side = f => { const v = moving(f).map(r => r[1] - med); return v.length >= 2 ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  const pos = f => { const v = moving(f).filter(r => r[2] > 0.15); return v.length >= 2 ? [v.reduce((a, r) => a + r[0], 0) / v.length, v.reduce((a, r) => a + r[2], 0) / v.length] : null; };
  return { izq: side(x => x < 0), der: side(x => x >= 0), pi: pos(x => x < 0), pd: pos(x => x >= 0) };
}

/**
 * Analiza un lanzamiento. seed = { t (s), x, y } normalizado: el centro del granito al soltar la piedra.
 * mode: 'piedra' (sin barredores: vueltas con la tira de color) o 'barrido' (con barredores: frecuencia y escobas).
 * Devuelve { rate, w, h, t0, mode, times[ms], pts[[x,y,r,score]|null], tape[]|null, sweep, brooms, end }
 */
export async function analyzeThrow(blob, seed, cal, { fps = 30, mode = 'piedra', maxSec = 45, signal, onProgress, stopRef, tape = 'amarillo' } = {}) {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('No puedo abrir el vídeo.')); });
    const dur = v.duration, VW = v.videoWidth, VH = v.videoHeight;
    const CW = 2 * HX * WR, CH = 2 * HY * WR;
    const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    const rate = Math.min(fps || 30, mode === 'barrido' ? 30 : 15), step = 1 / rate;
    const seekTo = t => new Promise(res => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = t; });
    // recorte del vídeo original centrado en (px, py) a escala s (px de recorte por px de vídeo)
    const grabCrop = (px, py, s) => {
      const sw = CW / s, sh = CH / s, sx = px - sw / 2, sy = py - sh / 2;
      ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, CW, CH);
      const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(VW, sx + sw), y1 = Math.min(VH, sy + sh);
      if (x1 > x0 && y1 > y0) ctx.drawImage(v, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * s, (y0 - sy) * s, (x1 - x0) * s, (y1 - y0) * s);
      return { img: ctx.getImageData(0, 0, CW, CH), sx, sy, s };
    };
    // radio de la piedra (px de vídeo) donde está ahora, según la geometría de la pista
    const rPxAt = (px, py, rGuess) => { const g = groundOf(cal, [px / VW, py / VH, rGuess / VW]); return g ? radiusAt(cal, g[0], g[1]) * VW : rGuess; };

    // semilla: el tamaño sale de la calibración (dos pasadas: el tamaño depende del sitio y al revés)
    let cx = seed.x * VW, cy = seed.y * VH, r = 0.01 * VW;
    for (let k = 0; k < 3; k++) r = rPxAt(cx, cy, r);
    const tEnd = Math.min(dur - 0.001, seed.t + maxSec);
    const HUE = tapeOf(tape).hue;
    const out = { rate, w: VW, h: VH, t0: seed.t, mode, tapeColor: tape, times: [], pts: [], tape: mode === 'piedra' ? [] : null, sweep: { izq: [], der: [] }, brooms: { izq: [], der: [] }, end: 'fin del vídeo' };
    const push = (t, p, tp, sw) => {
      out.times.push(Math.round(t * 1000)); out.pts.push(p);
      if (out.tape) out.tape.push(tp);
      out.sweep.izq.push(sw ? sw.izq : 0); out.sweep.der.push(sw ? sw.der : 0);
      out.brooms.izq.push(sw?.pi || null); out.brooms.der.push(sw?.pd || null);
    };
    // La plantilla abarca la piedra (el asa por encima del centro, el borde inferior por debajo), no el hielo de alrededor
    // Con barredores las escobas tapan la parte baja de la piedra (van delante, sobre el hielo): se sigue la parte alta y el asa.
    const SW_MODE = mode === 'barrido';
    const OFF = SW_MODE ? -0.45 : -0.15;                // centro de la caja de la plantilla respecto al centro del granito (en radios)
    const KB = SW_MODE ? 0.5 : KH;                      // media altura de la caja (en radios)
    const tw = 2 * WR, th = Math.round(2 * WR * KB);
    await seekTo(seed.t);
    let C = grabCrop(cx, cy, WR / r);
    const T0 = sample(C.img, CW / 2 - WR, CH / 2 + OFF * WR - WR * KB, 2 * WR, 2 * WR * KB, tw, th), T = T0.slice(), T0std = stdOf(T0);
    let lost = 0, prevGray = null;
    const hist = [];                                    // { t, X, Y } posiciones en la pista
    const g0 = groundOf(cal, [cx / VW, cy / VH, r / VW]); if (g0) hist.push({ t: seed.t, X: g0[0], Y: g0[1] });
    push(seed.t, [cx / VW, cy / VH, r / VW, 1], out.tape ? tapeFraction(C.img, CW / 2, CH / 2, WR, HUE) : null, null);
    if (mode === 'barrido') prevGray = grayCrop(C.img, CW / 2, CH / 2, WR);
    const maxLost = SW_MODE ? 4 * rate : Math.round(rate * 0.6);
    // predicción en la pista: recta ajustada al último 0,7 s (una piedra no acelera ni frena de golpe)
    const predict = t => {
      const real = hist.filter(h => !h.pred), last = real[real.length - 1] || hist[hist.length - 1];
      const H = real.filter(h => last.t - h.t <= (lost ? 1.5 : 0.7));
      if (H.length < 4) return { X: last.X, Y: last.Y, boot: true };
      const mt = H.reduce((a, h) => a + h.t, 0) / H.length;
      const fit = key => { const mv = H.reduce((a, h) => a + h[key], 0) / H.length; let n = 0, d = 0; for (const h of H) { n += (h.t - mt) * (h[key] - mv); d += (h.t - mt) ** 2; } const b = d ? n / d : 0; return mv + b * (t - mt); };
      return { X: fit('X'), Y: fit('Y'), boot: false };
    };
    const n = Math.max(1, Math.floor((tEnd - seed.t) * rate));
    for (let k = 1; k <= n; k++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      if (stopRef?.stop) { out.end = 'terminado a mano'; break; }
      const t = seed.t + k * step;
      await seekTo(t);
      const pr = predict(t), ip = imageOfGround(cal, pr.X, pr.Y);
      const px = ip[0] * VW, py = ip[1] * VH, rp = ip[2] * VW;
      if (!isFinite(px) || px < -0.5 * rp || px > VW + 0.5 * rp || py > VH - 0.4 * rp || py < 0) { out.end = 'la piedra sale de la imagen'; break; }
      const s = WR / rp;
      C = grabCrop(px, py, s);
      // búsqueda alrededor de donde debería estar, a tres tamaños
      let best = null;
      const boot = pr.boot || hist.length < 8;
      for (const sc of [0.94, 1, 1.06]) {
        const rr = WR * sc, w = Math.max(6, Math.round(2 * rr)), h = Math.max(5, Math.round(2 * rr * KB));
        const tpl = w === tw && h === th ? T : sample({ width: tw, height: th, data: toRGBA(T, tw, th) }, 0, 0, tw, th, w, h);
        const m = Math.min(CH / 2 - rr * KB - 2 - Math.abs(OFF) * rr, (boot ? 1.0 : 0.55) * rr * (1 + 0.15 * Math.min(lost, 8)));
        const ccy = CH / 2 + OFF * rr;
        const sx = Math.round(CW / 2 - rr - m), sy = Math.round(ccy - rr * KB - m), rw = Math.round(w + 2 * m), rh = Math.round(h + 2 * m);
        const region = sample(C.img, sx, sy, rw, rh, rw, rh);
        const prior = (x, y) => { const dx = (sx + x + rr - CW / 2) / rr, dy = (sy + y + rr * KB - ccy) / rr; return (boot ? 0.03 : 0.12) * (dx * dx + dy * dy); };
        const b = matchTemplate(region, rw, rh, tpl, w, h, prior);
        if (!best || b.score > best.score) best = { score: b.score, raw: b.raw, x: sx + b.x + rr, y: sy + b.y + rr * KB - OFF * rr, r: rr };
      }
      if (!best || best.raw < (SW_MODE ? 0.4 : MIN_SCORE)) {
        lost++;
        // tapada (escobas): se sigue donde debería estar, y el barrido se sigue midiendo alrededor
        let sw = null;
        if (SW_MODE) { const gc = grayCrop(C.img, CW / 2, CH / 2, WR); if (prevGray) sw = sweepMotion(prevGray, gc); prevGray = gc; }
        push(t, null, null, sw);
        hist.push({ t, X: pr.X, Y: pr.Y, pred: true });
        if (lost > maxLost) { out.end = 'piedra perdida'; break; }
        continue;
      }
      cx = C.sx + best.x / s; cy = C.sy + best.y / s; r = rp * (0.85 + 0.15 * best.r / WR); lost = 0;
      // la plantilla se adapta poco a poco (la piedra se ve más grande y desde más arriba al acercarse)
      const near = Math.hypot(best.x - CW / 2, best.y - CH / 2) < (SW_MODE ? 0.25 : 0.35) * WR;
      // al principio la piedra apenas se mueve en la imagen y la plantilla podría quedarse con el fondo: no se adapta hasta recorrer 2 m
      const moved = g0 && hist.length ? Math.abs(hist[hist.length - 1].Y - g0[1]) > 2 : true;
      if (near && moved && best.raw > (SW_MODE ? 0.55 : 0.7)) {
        const P = sample(C.img, best.x - best.r, best.y + OFF * best.r - best.r * KB, 2 * best.r, 2 * best.r * KB, tw, th);
        // con barredores, solo si lo encontrado sigue pareciéndose a la piedra del principio y no es una mancha lisa
        // (un palo o el cuerpo de un barredor que pasa por delante no deben «enseñar» a la plantilla)
        let ok = true;
        if (SW_MODE) { const r0 = matchTemplate(P, tw, th, T0, tw, th).raw; ok = r0 > 0.45 && stdOf(P) > 0.6 * T0std; }
        if (ok) { const a = SW_MODE ? 0.06 : 0.11, b = SW_MODE ? 0.02 : 0.04; for (let q = 0; q < T.length; q++) T[q] = (1 - a - b) * T[q] + a * P[q] + b * T0[q]; }
      }
      let sw = null;
      if (mode === 'barrido') { const gc = grayCrop(C.img, best.x, best.y, best.r); if (prevGray) sw = sweepMotion(prevGray, gc); prevGray = gc; }
      push(t, [cx / VW, cy / VH, r / VW, Math.round(best.raw * 100) / 100], out.tape ? tapeFraction(C.img, best.x, best.y, best.r, HUE) : null, sw);
      const g = groundOf(cal, [cx / VW, cy / VH, r / VW]);
      if (g) {
        hist.push({ t, X: g[0], Y: g[1] });
        while (hist.length > 4 * rate) hist.shift();
        if (g[1] < PISTA.BACK_NEAR - STONE_R) { out.end = 'pasa la back line (fuera de juego)'; break; }
        // se para: la posición en la pista no cambia más de 3 cm en 2 s
        const old = hist.filter(h => !h.pred && t - h.t <= STOP_SEC);
        if (k > rate * 3 && old.length && t - old[0].t > STOP_SEC - 0.1 && old.every(h => Math.hypot(h.X - g[0], h.Y - g[1]) < 0.03)) { out.end = 'piedra parada'; break; }
      }
      if (k % 3 === 0) { onProgress?.(k / n, `Siguiendo la piedra… ${Math.round(t - seed.t)} s`); await new Promise(res => setTimeout(res, 0)); }
    }
    // el vídeo se acaba con la piedra (casi) quieta: se da por parada ahí
    if (out.end === 'fin del vídeo' && stillAtEnd(hist)) out.end = 'piedra parada (al acabar el vídeo)';
    while (out.pts.length > 1 && !out.pts[out.pts.length - 1]) { for (const a of [out.times, out.pts, out.sweep.izq, out.sweep.der, out.brooms.izq, out.brooms.der, ...(out.tape ? [out.tape] : [])]) a.pop(); }
    return out;
  } finally {
    v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url);
  }
}
const STOP_SEC = 2;
// ¿la piedra estaba casi quieta al final? (menos de 8 cm en el último medio segundo)
function stillAtEnd(hist) {
  const real = hist.filter(h => !h.pred); if (real.length < 3) return false;
  const L = real[real.length - 1], W = real.filter(h => L.t - h.t <= 0.5);
  return W.length >= 2 && L.t - W[0].t >= 0.3 && W.every(h => Math.hypot(h.X - L.X, h.Y - L.Y) < 0.08);
}
function stdOf(f) { let m = 0, m2 = 0; for (let i = 0; i < f.length; i++) { m += f[i]; m2 += f[i] * f[i]; } m /= f.length; return Math.sqrt(Math.max(0, m2 / f.length - m * m)); }
function toRGBA(f, w, h) { const d = new Uint8ClampedArray(w * h * 4); for (let p = 0; p < w * h; p++) { d[p * 4] = f[p * 3]; d[p * 4 + 1] = f[p * 3 + 1]; d[p * 4 + 2] = f[p * 3 + 2]; d[p * 4 + 3] = 255; } return d; }

// ---------- Resultados ----------
// Ajuste lineal local (±win ms) de una serie: valor y pendiente (por segundo) en cada instante
function localFit(times, vals, win) {
  const n = times.length, val = new Array(n).fill(null), slope = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (vals[i] == null) continue;
    let st = 0, sv = 0, c = 0;
    const idx = [];
    for (let j = i; j >= 0 && times[i] - times[j] <= win; j--) if (vals[j] != null) idx.push(j);
    for (let j = i + 1; j < n && times[j] - times[i] <= win; j++) if (vals[j] != null) idx.push(j);
    if (idx.length < 3) { val[i] = vals[i]; continue; }
    for (const j of idx) { st += times[j]; sv += vals[j]; c++; }
    const mt = st / c, mv = sv / c; let num = 0, den = 0;
    for (const j of idx) { num += (times[j] - mt) * (vals[j] - mv); den += (times[j] - mt) ** 2; }
    const b = den ? num / den : 0;
    val[i] = mv + b * (times[i] - mt); slope[i] = b * 1000;
  }
  return { val, slope };
}
// Izquierda y derecha tal como se ven en la cámara (positivo = derecha de la imagen).
export const latOf = X => X;
export const sideTxt = cm => (Math.abs(cm) < 1 ? 'sobre la línea central' : `${Math.round(Math.abs(cm))} cm a la ${cm > 0 ? 'derecha' : 'izquierda'}`);

export function throwTrack(shot, cal) {
  const G = shot.pts.map(p => (p ? groundOf(cal, p) : null));
  const tm = shot.times;
  const fx = localFit(tm, G.map(g => (g ? g[0] : null)), 300), fy = localFit(tm, G.map(g => (g ? g[1] : null)), 450);
  const Gs = G.map((g, i) => (g ? [fx.val[i], fy.val[i]] : null));
  const speed = G.map((g, i) => (g && fx.slope[i] != null && fy.slope[i] != null ? Math.hypot(fx.slope[i], fy.slope[i]) : null));
  return { G, Gs, speed };
}

// Fase de rotación (vueltas) en el instante t a partir de las apariciones de la tira
function phaseAt(app, t) {
  if (app.length < 2) return null;
  if (t <= app[0]) return (t - app[0]) / (app[1] - app[0]);
  for (let k = 0; k < app.length - 1; k++) if (t <= app[k + 1]) return k + (t - app[k]) / (app[k + 1] - app[k]);
  const L = app.length - 1; return L + (t - app[L]) / (app[L] - app[L - 1]);
}

export function summarizeThrow(shot, cal) {
  const res = { end: shot.end, mode: shot.mode, duration: (shot.times[shot.times.length - 1] - shot.times[0]) / 1000 };
  res.tracked = shot.pts.length ? Math.round(shot.pts.filter(Boolean).length / shot.pts.length * 100) : 0;
  if (!cal) return res;
  const { Gs, speed } = throwTrack(shot, cal), tm = shot.times;
  const valid = Gs.map((g, i) => (g ? i : -1)).filter(i => i >= 0);
  if (valid.length < 3) return res;
  const at = i => ({ t: tm[i], X: Gs[i][0], Y: Gs[i][1], lat: latOf(Gs[i][0]) * 100 });
  res.release = at(valid[0]);
  // cruces de las líneas (la piedra viene hacia la cámara: Y baja)
  const cross = L => {
    for (let k = 1; k < valid.length; k++) {
      const a = Gs[valid[k - 1]], b = Gs[valid[k]];
      if (a[1] > L && b[1] <= L) {
        const f = (a[1] - L) / (a[1] - b[1]), t = tm[valid[k - 1]] + f * (tm[valid[k]] - tm[valid[k - 1]]);
        const X = a[0] + f * (b[0] - a[0]), i = Math.abs(tm[valid[k]] - t) < Math.abs(tm[valid[k - 1]] - t) ? valid[k] : valid[k - 1];
        return { t, X, lat: latOf(X) * 100, v: speed[i] };
      }
    }
    return null;
  };
  res.farHog = res.release.Y > PISTA.HOG_FAR ? cross(PISTA.HOG_FAR) : null;
  res.nearHog = cross(PISTA.HOG_NEAR);
  if (res.farHog && res.nearHog) res.hogHog = { dt: (res.nearHog.t - res.farHog.t) / 1000, v: HOG_TO_HOG / ((res.nearHog.t - res.farHog.t) / 1000) };
  const li = valid[valid.length - 1];
  res.last = at(li);
  const lastSp = speed[li];
  const stopped = /parada/.test(shot.end) || (shot.end === 'fin del vídeo' && lastSp != null && lastSp < 0.12 && res.duration > 3);
  if (stopped && !/parada/.test(shot.end)) res.end = 'piedra parada (al acabar el vídeo)';
  if (stopped) {
    // instante de parada: primera vez que la velocidad baja de 5 cm/s (si no, el último punto)
    let si = li; for (const i of valid) if (tm[i] > (res.nearHog?.t ?? res.release.t) && speed[i] != null && speed[i] < 0.05) { si = i; break; }
    const f = res.last;
    res.stop = { t: tm[si], X: f.X, Y: f.Y, lat: f.lat, dist: Math.hypot(f.X, f.Y), inHouse: Math.hypot(f.X, f.Y) <= PISTA.HOUSE_R + STONE_R };
    if (res.nearHog) res.hogStop = (res.stop.t - res.nearHog.t) / 1000;
  }
  // curva: cuánto se desplaza lateralmente desde la hog lejana (o la liberación) hasta el final
  const from = res.farHog || res.release;
  res.curl = res.last.lat - from.lat;
  // giro horario (visto desde arriba) = la piedra curva hacia la derecha de quien lanza = hacia la izquierda de la cámara
  if (Math.abs(res.curl) >= 15) res.rotGuess = res.curl < 0 ? 'IN TURN (CLOCK)' : 'OUT TURN (COUNTER)';
  const sp = speed.filter(x => x != null);
  res.vmax = sp.length ? Math.max(...sp) : null;
  res.profile = valid.map(i => [Gs[i][1], latOf(Gs[i][0]) * 100, tm[i]]);
  // vueltas con la tira de color
  if (shot.tape) {
    const R = countRotations(tm, detrendTape(tm, shot.tape));
    if (R && R.times.length >= 2) {
      const app = R.times, rps = R.rps;
      const ph = t => phaseAt(app, t);
      const span = (a, b) => (a != null && b != null ? ph(b) - ph(a) : null);
      const tEnd = res.stop?.t ?? res.last.t;
      res.rot = {
        seen: app.length, rps, secPerTurn: rps ? 1 / rps : null, times: app,
        hogHog: res.hogHog ? span(res.farHog.t, res.nearHog.t) : null,
        hogStop: res.nearHog ? span(res.nearHog.t, tEnd) : null,
        total: span(res.release.t, tEnd),
        // fiable si las apariciones cubren el tramo; si no, es una estimación con el ritmo medido
        estHogHog: res.farHog ? res.farHog.t < app[0] - 0.6 / (rps || 1) * 1000 : false,
        estHogStop: tEnd > app[app.length - 1] + 0.6 / (rps || 1) * 1000
      };
    } else res.rot = { seen: R ? R.times.length : 0 };
  }
  // barrido
  if (shot.mode === 'barrido') {
    const sw = sweepFrequency(shot);
    const Yat = t => { let b = null, bd = 1e9; for (const i of valid) { const d = Math.abs(tm[i] - t); if (d < bd) { bd = d; b = Gs[i][1]; } } return b; };
    // izquierda/derecha tal como se ven en la cámara
    const side = (list, camSide) => {
      if (!list.length) return null;
      const ys = list.map(x => Yat(x.t)).filter(y => y != null);
      const P = shot.brooms?.[camSide] || [], win = list.map(x => x.t), lat = [], ahead = [];
      P.forEach((p, i) => {
        if (!p || !shot.pts[i] || !win.some(t => Math.abs(t - tm[i]) <= 700)) return;
        const st = shot.pts[i], g0 = groundOf(cal, st);
        const bx = st[0] + p[0] * st[2], by = st[1] + p[1] * st[2] * cal.aspect, gb = toSheet(cal, [bx, by]);   // la escoba está sobre el hielo
        if (g0 && gb && isFinite(gb[0])) { lat.push(latOf(gb[0] - g0[0]) * 100); ahead.push((g0[1] - gb[1]) * 100); }
      });
      const med = a => (a.length >= 5 ? a.slice().sort((x, y) => x - y)[a.length >> 1] : null);
      // tiempo barriendo: tramos con ventanas detectadas (se unen huecos de hasta 1,5 s); cada ventana mira 2 s
      let secs = 0, a0 = null, a1 = null;
      for (const w of list) { if (a1 != null && w.t - a1 <= 1500) a1 = w.t; else { if (a0 != null) secs += (a1 - a0) / 1000 + 2; a0 = a1 = w.t; } }
      if (a0 != null) secs += (a1 - a0) / 1000 + 2;
      secs = Math.min(secs, res.duration);
      const mean = list.reduce((a, b) => a + b.f, 0) / list.length;
      return {
        secs: Math.round(secs * 10) / 10, mean, max: Math.max(...list.map(x => x.f)),
        strokes: Math.round(mean * secs), from: ys.length ? Math.max(...ys) : null, to: ys.length ? Math.min(...ys) : null,
        latCm: med(lat), aheadCm: med(ahead), windows: list
      };
    };
    res.sweep = { izq: side(sw.izq, 'izq'), der: side(sw.der, 'der') };
    res.strokes = (res.sweep.izq?.strokes || 0) + (res.sweep.der?.strokes || 0);
  }
  return res;
}

// ---------- Zoom virtual que sigue a la piedra ----------
// Devuelve { cx, cy, z } para el instante t (s): la piedra ocupa ~1/9 del ancho; suavizado para que no tiemble.
export function followView(shot, t, { fill = 0.11, maxZ = 8 } = {}) {
  if (!shot?.times.length) return null;
  const ms = t * 1000, T = shot.times;
  let i = 0; while (i < T.length - 1 && T[i + 1] <= ms) i++;
  if (ms < T[0] - 800 || ms > T[T.length - 1] + 2500) return null;
  let sx = 0, sy = 0, sr = 0, c = 0;
  for (let j = Math.max(0, i - 6); j <= Math.min(T.length - 1, i + 6); j++) { const p = shot.pts[j]; if (p) { sx += p[0]; sy += p[1]; sr += p[2]; c++; } }
  if (!c) return null;
  const r = sr / c, z = Math.max(1, Math.min(maxZ, fill / (2 * r)));
  return { cx: sx / c, cy: sy / c, z };
}

// ---------- Dibujo sobre el vídeo ----------
export function drawPista(ctx, o, cal) {
  if (!cal) return;
  const r = o.rect, S = ([X, Y]) => { const [x, y] = toImage(cal, [X, Y]); return [r.x + x * r.w, r.y + y * r.h]; };
  const seg = (a, b) => { ctx.beginPath(); ctx.moveTo(...S(a)); ctx.lineTo(...S(b)); ctx.stroke(); };
  ctx.save(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(91,157,255,.9)'; ctx.setLineDash([6, 4]);
  for (const Yc of [0, PISTA.TEE_FAR]) {
    for (const R of [RINGS[RINGS.length - 1], RINGS[1]]) { ctx.beginPath(); for (let a = 0; a <= 64; a++) { const q = S([R * Math.cos(a / 32 * Math.PI), Yc + R * Math.sin(a / 32 * Math.PI)]); a ? ctx.lineTo(...q) : ctx.moveTo(...q); } ctx.stroke(); }
    seg([-PISTA.HALF_W, Yc], [PISTA.HALF_W, Yc]);
  }
  seg([0, PISTA.BACK_NEAR], [0, PISTA.BACK_FAR]);
  ctx.strokeStyle = 'rgba(255,107,94,.95)';
  seg([-PISTA.HALF_W, PISTA.HOG_NEAR], [PISTA.HALF_W, PISTA.HOG_NEAR]); seg([-PISTA.HALF_W, PISTA.HOG_FAR], [PISTA.HALF_W, PISTA.HOG_FAR]);
  ctx.restore();
}
export function drawThrow(ctx, o, shot, t, { trail = true, active = true } = {}) {
  if (!shot) return;
  const r = o.rect, S = p => [r.x + p[0] * r.w, r.y + p[1] * r.h], ms = t * 1000;
  let i = -1;
  for (let j = 0; j < shot.times.length; j++) { if (shot.times[j] <= ms + 20) i = j; else break; }
  if (i < 0 || ms > shot.times[shot.times.length - 1] + 2500) return;
  const k = Math.max(1, Math.min(3, (o.out?.w || r.w) / 500));
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 2;
  if (trail) {
    ctx.strokeStyle = '#ff6b5e'; ctx.lineWidth = 2.5 * k; ctx.beginPath(); let pen = false;
    for (let j = 0; j <= i; j++) { const p = shot.pts[j]; if (!p) { pen = false; continue; } const q = S([p[0], p[1] + (CENTER_H / STONE_R) * p[2] * (o.vw / o.vh)]); pen ? ctx.lineTo(...q) : ctx.moveTo(...q); pen = true; }
    ctx.stroke();
  }
  const p = shot.pts[i];
  if (p) {
    const q = S(p), rx = p[2] * r.w;
    ctx.strokeStyle = active ? '#FFD618' : 'rgba(255,214,24,.6)'; ctx.lineWidth = 2.5 * k;
    ctx.beginPath(); ctx.ellipse(q[0], q[1], rx * 1.2, rx * KH * 1.2, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}
export { imageOfGround };

// ---------- Aviso de formato: vídeo en vertical o con bandas negras ----------
// Mira un fotograma: columnas (o filas) del borde casi negras y sin detalle = bandas.
export function formatIssue(video) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const W = 160, H = Math.max(2, Math.round(W * vh / vw));
  let bars = { l: 0, r: 0, t: 0, b: 0 };
  try {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(video, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, L = (i, j) => { const k = (j * W + i) * 4; return 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]; };
    const dark = vals => { let m = 0, m2 = 0; for (const v of vals) { m += v; m2 += v * v; } m /= vals.length; return m < 18 && Math.sqrt(Math.max(0, m2 / vals.length - m * m)) < 6; };
    const col = i => { const a = []; for (let j = 0; j < H; j++) a.push(L(i, j)); return a; };
    const row = j => { const a = []; for (let i = 0; i < W; i++) a.push(L(i, j)); return a; };
    while (bars.l < W / 2 && dark(col(bars.l))) bars.l++;
    while (bars.r < W / 2 && dark(col(W - 1 - bars.r))) bars.r++;
    while (bars.t < H / 2 && dark(row(bars.t))) bars.t++;
    while (bars.b < H / 2 && dark(row(H - 1 - bars.b))) bars.b++;
    if (bars.l >= W / 2) return null;   // fotograma negro: no se puede saber
  } catch (e) { /* sin acceso a los píxeles */ }
  const useW = (W - bars.l - bars.r) / W, useH = (H - bars.t - bars.b) / H;
  const portrait = vh > vw * 1.05, side = useW < 0.85, top = useH < 0.85;
  if (!portrait && !side && !top) return null;
  return { portrait, bars: side || top, useful: Math.round(useW * useH * 100) };
}
export function formatIssueText(f) {
  if (!f) return '';
  const what = f.portrait ? 'Este vídeo está grabado en vertical' : 'Este vídeo tiene bandas negras';
  return `${what}${f.useful < 95 ? `: solo se aprovecha el ${f.useful} % de la imagen` : ''}. La parte lejana de la pista (hog de salida, liberación) se mide con menos precisión. Para la próxima, graba en horizontal y a pantalla completa.`;
}
