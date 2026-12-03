// Seguimiento de la piedra: se toca la piedra una vez y la app la sigue sola por correlación de imagen
// (plantilla que se adapta poco a poco y busca a tres tamaños, porque de frente la piedra crece al acercarse).
// Todo en el dispositivo. La medida real sale del propio diámetro de la piedra (unos 29 cm).

export const STONE_CM = 29.1;          // diámetro de una piedra de curling (circunferencia máx. 91,44 cm)
const WORK_R = 16;                     // radio de trabajo en píxeles (se reduce la imagen hasta ahí)
const KH = 0.75;                       // la piedra se ve como una elipse: alto = 0,75 × ancho
const MAX_RATE = 60;
const MIN_SCORE = 0.45;

// ---------- Utilidades de imagen ----------
export function grab(v, cv, ctx) { ctx.drawImage(v, 0, 0, cv.width, cv.height); return ctx.getImageData(0, 0, cv.width, cv.height); }
// recorte (con bordes repetidos) a tamaño w×h desde la caja (x, y, bw, bh) de img, con interpolación bilineal
export function sample(img, x, y, bw, bh, w, h) {
  const out = new Float32Array(w * h * 3), W = img.width, H = img.height, d = img.data;
  for (let j = 0; j < h; j++) {
    const sy = Math.min(H - 1, Math.max(0, y + (j + 0.5) * bh / h - 0.5)), y0 = Math.floor(sy), y1 = Math.min(H - 1, y0 + 1), fy = sy - y0;
    for (let i = 0; i < w; i++) {
      const sx = Math.min(W - 1, Math.max(0, x + (i + 0.5) * bw / w - 0.5)), x0 = Math.floor(sx), x1 = Math.min(W - 1, x0 + 1), fx = sx - x0;
      const a = (y0 * W + x0) * 4, b = (y0 * W + x1) * 4, c = (y1 * W + x0) * 4, e = (y1 * W + x1) * 4, o = (j * w + i) * 3;
      for (let k = 0; k < 3; k++) out[o + k] = (d[a + k] * (1 - fx) + d[b + k] * fx) * (1 - fy) + (d[c + k] * (1 - fx) + d[e + k] * fx) * fy;
    }
  }
  return out;
}
// Correlación normalizada (como TM_CCOEFF_NORMED en tres canales) solo dentro de la elipse de la piedra:
// así no cuentan el hielo, las líneas ni los anillos que quedan en las esquinas de la caja.
// Devuelve {score, x, y} = mejor esquina. prior(x, y) opcional resta puntos lejos de donde se espera.
const maskCache = new Map();
function ellipseMask(tw, th) {
  const k = tw + 'x' + th;
  if (!maskCache.has(k)) {
    const idx = [];
    for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) { const ex = (i + 0.5 - tw / 2) / (tw / 2), ey = (j + 0.5 - th / 2) / (th / 2); if (ex * ex + ey * ey <= 1.0) idx.push(j * tw + i); }
    maskCache.set(k, Int32Array.from(idx));
  }
  return maskCache.get(k);
}
export function matchTemplate(region, rw, rh, tpl, tw, th, prior = null) {
  const M = ellipseMask(tw, th), n = M.length;
  const tm = [0, 0, 0];
  for (const p of M) for (let k = 0; k < 3; k++) tm[k] += tpl[p * 3 + k];
  for (let k = 0; k < 3; k++) tm[k] /= n;
  const t0 = new Float32Array(n * 3); let tss = 0;
  M.forEach((p, q) => { for (let k = 0; k < 3; k++) { const v = tpl[p * 3 + k] - tm[k]; t0[q * 3 + k] = v; tss += v * v; } });
  // posición de cada píxel de la máscara dentro de la región (desplazamiento relativo a la esquina)
  const off = new Int32Array(n); M.forEach((p, q) => { off[q] = (Math.floor(p / tw) * rw + (p % tw)) * 3; });
  let best = { score: -2, x: 0, y: 0 };
  for (let y = 0; y + th <= rh; y++) for (let x = 0; x + tw <= rw; x++) {
    const base = (y * rw + x) * 3;
    let num = 0, s0 = 0, s1 = 0, s2 = 0, q0 = 0, q1 = 0, q2 = 0;
    for (let q = 0; q < n; q++) {
      const o = base + off[q], a = region[o], b = region[o + 1], c = region[o + 2];
      num += t0[q * 3] * a + t0[q * 3 + 1] * b + t0[q * 3 + 2] * c;
      s0 += a; s1 += b; s2 += c; q0 += a * a; q1 += b * b; q2 += c * c;
    }
    const iss = (q0 - s0 * s0 / n) + (q1 - s1 * s1 / n) + (q2 - s2 * s2 / n);
    let sc = num / Math.sqrt(Math.max(1e-6, tss * iss));
    const raw = sc;
    if (prior) sc -= prior(x, y);
    if (sc > best.score) best = { score: sc, raw, x, y };
  }
  return best;
}

// ---------- Seguimiento ----------
// Un paso de seguimiento por fotograma. img = ImageData a escala de trabajo. Devuelve
// { cx, cy, r, score } si la encuentra, { lost: true } si no, o { out: true } si la piedra sale de la imagen.
export class StoneTracker {
  constructor(img, cx, cy, r) {
    this.cx = cx; this.cy = cy; this.r = r; this.vx = 0; this.vy = 0; this.lost = 0;
    this.tw = Math.max(6, Math.round(2 * r)); this.th = Math.max(5, Math.round(2 * r * KH));
    this.T0 = sample(img, cx - r, cy - r * KH, 2 * r, 2 * r * KH, this.tw, this.th);
    this.T = this.T0.slice();
  }
  step(img) {
    const { tw, th } = this, W = img.width, H = img.height;
    let { cx, cy, r, vx, vy, lost } = this;
    const px = cx + vx, py = cy + vy;
    if (px - 0.6 * r < 0 || px + 0.6 * r > W || py - 0.5 * r < 0 || py + 0.5 * r > H) return { out: true };
    let best = null;
    for (const sc of [0.95, 1, 1.05]) {
      const rr = r * sc, w = Math.max(6, Math.round(2 * rr)), h = Math.max(5, Math.round(2 * rr * KH));
      const tpl = w === tw && h === th ? this.T : sample({ width: tw, height: th, data: toRGBA(this.T, tw, th) }, 0, 0, tw, th, w, h);
      const m = Math.max(0.8 * rr, 1.5 * Math.hypot(vx, vy) + 0.5 * rr) * (1 + lost);
      const sx = Math.round(px - rr - m), sy = Math.round(py - rr * KH - m), rw = Math.round(w + 2 * m), rh = Math.round(h + 2 * m);
      const region = sample(img, sx, sy, rw, rh, rw, rh);
      // penaliza alejarse de donde debería estar según su velocidad (una piedra no se para ni salta de golpe)
      const prior = (x, y) => { const dx = (sx + x + rr - px) / rr, dy = (sy + y + rr * KH - py) / rr; return 0.04 * (dx * dx + dy * dy); };
      const b = matchTemplate(region, rw, rh, tpl, w, h, prior);
      if (!best || b.score > best.score) best = { score: b.score, raw: b.raw, cx: sx + b.x + rr, cy: sy + b.y + rr * KH, r: rr };
    }
    const out = best && (best.cx < -0.3 * best.r || best.cx > W + 0.3 * best.r || best.cy < 0 || best.cy > H + 0.3 * best.r);
    if (out) return { out: true };
    if (!best || best.raw < MIN_SCORE) {
      this.lost++; this.cx = px; this.cy = py;
      return { lost: true };
    }
    this.vx = 0.6 * (best.cx - cx) + 0.4 * vx; this.vy = 0.6 * (best.cy - cy) + 0.4 * vy;
    this.cx = best.cx; this.cy = best.cy; this.r = 0.8 * r + 0.2 * best.r; this.lost = 0;
    if (best.raw > 0.6) {
      const P = sample(img, this.cx - this.r, this.cy - this.r * KH, 2 * this.r, 2 * this.r * KH, tw, th);
      for (let k = 0; k < this.T.length; k++) this.T[k] = 0.75 * this.T[k] + 0.15 * P[k] + 0.10 * this.T0[k];
    }
    return { cx: this.cx, cy: this.cy, r: this.r, score: best.raw };
  }
}

/**
 * Sigue la piedra desde el fotograma semilla, hacia delante y hacia atrás.
 * seed = { t (s), x, y, r } en coordenadas normalizadas (x, y en 0–1; r como fracción del ancho).
 * onlyForward: solo hacia delante (para volver a seguir tras una corrección).
 */
export async function trackStone(blob, seed, { fps = 30, onProgress, signal, onlyForward = false, base = null } = {}) {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('No puedo abrir el vídeo.')); });
    const dur = v.duration, VW = v.videoWidth, VH = v.videoHeight;
    const rPx = seed.r * VW;
    const S = Math.min(1, WORK_R / Math.max(2, rPx));
    const cv = document.createElement('canvas'); cv.width = Math.max(8, Math.round(VW * S)); cv.height = Math.max(8, Math.round(VH * S));
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const rate = base?.rate || Math.min(fps || 30, MAX_RATE), step = 1 / rate;
    const n = base?.times.length || Math.max(1, Math.floor(dur * rate));
    const times = base ? base.times.slice() : Array.from({ length: n }, (_, i) => Math.round(Math.min(dur - 0.001, (i + 0.5) * step) * 1000));
    const pts = base ? base.pts.slice() : new Array(n).fill(null);
    let si = Math.max(0, stoneIndexAt({ times, rate }, seed.t));
    if (stoneIndexAt({ times, rate }, seed.t) < 0) { let bd = 1e9; times.forEach((tm, i) => { const d = Math.abs(tm - seed.t * 1000); if (d < bd) { bd = d; si = i; } }); }
    const seekTo = t => new Promise(res => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = t; });
    const W = cv.width, H = cv.height;
    const total = onlyForward ? n - si : n;
    let doneCount = 0;
    const toW = (cx, cy, r, sc) => [cx / W, cy / H, r / W, Math.round(sc * 100) / 100];

    const run = async dir => {
      await seekTo(times[si] / 1000);
      const tk = new StoneTracker(grab(v, cv, ctx), seed.x * W, seed.y * H, seed.r * W);
      pts[si] = toW(tk.cx, tk.cy, tk.r, 1);
      for (let i = si + dir; i >= 0 && i < n; i += dir) {
        if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
        await seekTo(times[i] / 1000);
        const res = tk.step(grab(v, cv, ctx));
        if (res.out) break;
        if (res.lost) { pts[i] = null; if (tk.lost > 4) break; }
        else pts[i] = toW(res.cx, res.cy, res.r, res.score);
        doneCount++;
        if (doneCount % 3 === 0) { onProgress?.(Math.min(1, doneCount / total), `Siguiendo la piedra… ${Math.round(Math.min(1, doneCount / total) * 100)} %`); await new Promise(r => setTimeout(r, 0)); }
      }
    };
    if (onlyForward) for (let i = si + 1; i < n; i++) pts[i] = null;
    await run(1);
    if (!onlyForward) await run(-1);
    return { rate, w: VW, h: VH, times, pts, seed: { ...seed, i: si } };
  } finally {
    v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url);
  }
}
function toRGBA(f, w, h) { const d = new Uint8ClampedArray(w * h * 4); for (let p = 0; p < w * h; p++) { d[p * 4] = f[p * 3]; d[p * 4 + 1] = f[p * 3 + 1]; d[p * 4 + 2] = f[p * 3 + 2]; d[p * 4 + 3] = 255; } return d; }

// ---------- Lectura ----------
export function stoneIndexAt(tr, t) {
  const ms = t * 1000, T = tr.times;
  if (!T.length) return -1;
  let lo = 0, hi = T.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] < ms) lo = m + 1; else hi = m; }
  if (lo > 0 && Math.abs(T[lo - 1] - ms) < Math.abs(T[lo] - ms)) lo--;
  return Math.abs(T[lo] - ms) <= 1000 / tr.rate * 1.5 ? lo : -1;
}
export const stoneAt = (tr, i) => (i < 0 ? null : tr.pts[i]);
export function stoneStats(tr) {
  const n = tr.pts.length, ok = tr.pts.filter(Boolean).length;
  return { frames: n, tracked: ok, pct: n ? Math.round(ok / n * 100) : 0 };
}

// Velocidad (m/s) suavizada en cada fotograma: desplazamiento medido en diámetros de piedra.
export function stoneSpeeds(tr) {
  const P = tr.pts, out = new Array(P.length).fill(null);
  for (let i = 0; i < P.length; i++) {
    const a = P[i - 2], b = P[i + 2];
    if (!a || !b || !P[i]) continue;
    const dx = (b[0] - a[0]) * tr.w, dy = (b[1] - a[1]) * tr.h, dPx = Math.hypot(dx, dy);
    const diam = 2 * P[i][2] * tr.w, dt = (tr.times[i + 2] - tr.times[i - 2]) / 1000;
    if (diam > 0 && dt > 0) out[i] = dPx / diam * STONE_CM / 100 / dt;
  }
  return out;
}
// Desvío lateral (cm) respecto a la recta entre el primer y el último punto seguidos.
export function stoneDeviation(tr) {
  const idx = tr.pts.map((p, i) => (p ? i : -1)).filter(i => i >= 0);
  if (idx.length < 3) return tr.pts.map(() => null);
  const A = tr.pts[idx[0]], B = tr.pts[idx[idx.length - 1]];
  const ax = A[0] * tr.w, ay = A[1] * tr.h, bx = B[0] * tr.w, by = B[1] * tr.h, L = Math.hypot(bx - ax, by - ay) || 1;
  return tr.pts.map(p => {
    if (!p) return null;
    const px = p[0] * tr.w, py = p[1] * tr.h;
    const d = ((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / L;   // con signo: + a un lado, − al otro
    return d / (2 * p[2] * tr.w) * STONE_CM;
  });
}
// Sentido de avance de la piedra (1 = hacia la derecha o hacia la cámara).
export function stoneForward(tr, mode) {
  const idx = tr.pts.map((p, i) => (p ? i : -1)).filter(i => i >= 0);
  if (idx.length < 2) return 1;
  const A = tr.pts[idx[0]], B = tr.pts[idx[idx.length - 1]];
  return mode === 'frente' ? Math.sign(B[1] - A[1]) || 1 : Math.sign(B[0] - A[0]) || 1;
}

// ---------- Marcas automáticas ----------
/**
 * Inicio del impulso desde el hack (H): comienzo del último avance continuo de la piedra (o de la cadera).
 * Liberación (L): cuando la mano de la piedra se separa de ella y ya no vuelve.
 * fwd: serie de posiciones en el sentido de avance (número o null), times en ms, scale: px por diámetro.
 */
export function detectDrive(times, fwd) {
  const idx = fwd.map((v, i) => (v == null ? -1 : i)).filter(i => i >= 0);
  if (idx.length < 10) return null;
  // velocidad suavizada (ventana de 7)
  const vel = new Array(fwd.length).fill(null);
  for (const i of idx) {
    const a = idx.find(j => j >= i - 3), b = [...idx].reverse().find(j => j <= i + 3);
    if (a == null || b == null || b === a) continue;
    vel[i] = (fwd[b] - fwd[a]) / ((times[b] - times[a]) / 1000);
  }
  const vs = idx.map(i => vel[i]).filter(v => v != null);
  const vmax = Math.max(...vs);
  if (!(vmax > 0)) return null;
  // se recorre hacia atrás desde el último fotograma con avance claro
  let end = idx.length - 1;
  while (end > 0 && !(vel[idx[end]] > 0.25 * vmax)) end--;
  let k = end;
  while (k > 0 && vel[idx[k - 1]] != null && vel[idx[k - 1]] > 0.05 * vmax) k--;
  if (k === 0 || end - k < 5) return null;    // empieza ya en movimiento o es demasiado corto
  return times[idx[k]];
}
export function detectRelease(times, handDist, from = 0) {
  // handDist: distancia mano–piedra en diámetros (o null). Liberación = primer fotograma tras el cual
  // la distancia supera en 0,5 diámetros a la de agarre y no vuelve a bajar.
  const idx = handDist.map((v, i) => (v == null ? -1 : i)).filter(i => i >= 0 && times[i] >= from);
  if (idx.length < 8) return null;
  const grip = idx.slice(0, Math.max(5, Math.floor(idx.length / 3))).map(i => handDist[i]).sort((a, b) => a - b);
  const g = grip[Math.floor(grip.length / 2)];
  for (let k = 0; k < idx.length - 3; k++) {
    const rest = idx.slice(k);
    if (rest.every(i => handDist[i] > g + 0.5)) return k > 0 ? times[idx[k]] : null;
  }
  return null;
}

// ---------- Dibujo ----------
export function drawStone(ctx, o, tr, i, { editing = false, trail = true } = {}) {
  if (!tr) return;
  const r = o.rect, k = r.w / 400;
  const S = p => [r.x + p[0] * r.w, r.y + p[1] * r.h];
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 2 * k;
  if (trail) {
    // pasado: línea continua; futuro: discontinua y tenue
    const path = (from, to) => {
      ctx.beginPath(); let pen = false;
      for (let j = from; j <= to; j++) { const p = tr.pts[j]; if (!p) { pen = false; continue; } const q = S(p); pen ? ctx.lineTo(...q) : ctx.moveTo(...q); pen = true; }
      ctx.stroke();
    };
    const cur = i >= 0 ? i : tr.pts.length - 1;
    ctx.lineWidth = Math.max(2, 3 * k); ctx.strokeStyle = '#ff6b5e'; path(0, cur);
    ctx.save(); ctx.setLineDash([5 * k, 6 * k]); ctx.globalAlpha = 0.45; path(cur, tr.pts.length - 1); ctx.restore();
  }
  const p = i >= 0 ? tr.pts[i] : null;
  if (p) {
    const q = S(p), rx = p[2] * r.w, ry = rx * KH;
    ctx.lineWidth = Math.max(2, (editing ? 3 : 2.5) * k);
    ctx.strokeStyle = editing ? '#ffffff' : '#FFD618';
    ctx.beginPath(); ctx.ellipse(q[0], q[1], rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(q[0], q[1], Math.max(2.5, 3 * k), 0, Math.PI * 2); ctx.fillStyle = '#FFD618'; ctx.fill();
  }
  ctx.restore();
}
export { KH as STONE_KH };
