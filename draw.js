// Dibujo sobre el vídeo. Las coordenadas se guardan normalizadas (0–1) respecto a la imagen del vídeo,
// así los dibujos encajan en vertical, en horizontal y al exportar.

export const TOOLS = [
  { id: 'line', label: 'Línea', icon: 'segmento' },
  { id: 'arrow', label: 'Flecha', icon: 'arrow-up-right' },
  { id: 'angle', label: 'Ángulo', icon: 'drafting-compass' },
  { id: 'degree', label: 'Grados respecto a la horizontal', icon: 'inclinacion' },
  { id: 'circle', label: 'Círculo', icon: 'circle' },
  { id: 'box', label: 'Caja', icon: 'square' },
  { id: 'free', label: 'A mano', icon: 'pen-line' },
  { id: 'text', label: 'Texto', icon: 'type' },
  { id: 'ruler', label: 'Regla', icon: 'ruler' }
];
export const COLORS = [
  { id: 'rojo', label: 'Rojo', v: '#E63323' }, { id: 'amarillo', label: 'Amarillo', v: '#FFD618' },
  { id: 'azul', label: 'Azul', v: '#2CA5DE' }, { id: 'blanco', label: 'Blanco', v: '#FFFFFF' },
  { id: 'negro', label: 'Negro', v: '#0F141A' }, { id: 'verde', label: 'Verde', v: '#4CC38A' }
];
export const WEIGHTS = [{ id: 2, label: 'Fino' }, { id: 4, label: 'Medio' }, { id: 6, label: 'Grueso' }];

// Rectángulo que ocupa la imagen del vídeo dentro de un contenedor (object-fit: contain).
export function contentRect(cw, ch, vw, vh) {
  if (!vw || !vh) return { x: 0, y: 0, w: cw, h: ch };
  const s = Math.min(cw / vw, ch / vh), w = vw * s, h = vh * s;
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}

const toScr = (p, r) => [r.x + p[0] * r.w, r.y + p[1] * r.h];
const vpx = (a, b, o) => Math.hypot((b[0] - a[0]) * o.vw, (b[1] - a[1]) * o.vh);

export function angleDeg(a, v, b, o) {
  const a1 = Math.atan2((a[1] - v[1]) * o.vh, (a[0] - v[0]) * o.vw);
  const a2 = Math.atan2((b[1] - v[1]) * o.vh, (b[0] - v[0]) * o.vw);
  let d = Math.abs(a1 - a2) * 180 / Math.PI;
  if (d > 180) d = 360 - d;
  return d;
}
export function degreeFromHorizontal(a, b, o) {
  const dx = Math.abs((b[0] - a[0]) * o.vw), dy = Math.abs((b[1] - a[1]) * o.vh);
  return Math.atan2(dy, dx) * 180 / Math.PI;
}
export function rulerLength(a, b, o, calib) {
  if (!calib) return null;
  const ref = vpx(calib.p1, calib.p2, o);
  if (!ref) return null;
  return vpx(a, b, o) / ref * calib.real_length;
}
const fmtNum = (n, d = 0) => n.toFixed(d).replace('.', ',');

function pill(ctx, x, y, text, k) {
  const fs = Math.max(12, 14 * k);
  ctx.font = `700 ${fs}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + fs, h = fs * 1.6;
  ctx.fillStyle = 'rgba(15,20,26,.85)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y - h / 2, w, h, h / 2); else ctx.rect(x, y - h / 2, w, h);
  ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x + fs / 2, y + 1);
}

// Pinta una anotación. o = {rect, vw, vh, calib}
export function renderAnnotation(ctx, a, o) {
  const r = o.rect, k = r.w / 400;
  const lw = Math.max(1.5, (a.thickness || 4) * k);
  const P = (a.points || []).map(p => toScr(p, r));
  ctx.save();
  ctx.strokeStyle = a.color; ctx.fillStyle = a.color;
  ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // contorno oscuro fino para que se lea sobre el hielo
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 2 * k;
  const line = (p, q) => { ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q); ctx.stroke(); };
  switch (a.tool) {
    case 'line': if (P[1]) line(P[0], P[1]); break;
    case 'arrow': {
      if (!P[1]) break;
      line(P[0], P[1]);
      const ang = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]), hl = Math.max(10, lw * 3.5);
      ctx.beginPath();
      ctx.moveTo(...P[1]);
      ctx.lineTo(P[1][0] - hl * Math.cos(ang - 0.45), P[1][1] - hl * Math.sin(ang - 0.45));
      ctx.lineTo(P[1][0] - hl * Math.cos(ang + 0.45), P[1][1] - hl * Math.sin(ang + 0.45));
      ctx.closePath(); ctx.fill();
      break;
    }
    case 'angle': {
      // points: [vértice, A, B]
      if (!P[1]) break;
      line(P[0], P[1]);
      if (P[2]) {
        line(P[0], P[2]);
        const a1 = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]);
        const a2 = Math.atan2(P[2][1] - P[0][1], P[2][0] - P[0][0]);
        let start = a1, end = a2, diff = end - start;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        const rad = Math.max(18, 28 * k);
        ctx.beginPath(); ctx.arc(P[0][0], P[0][1], rad, start, start + diff, diff < 0); ctx.stroke();
        ctx.shadowBlur = 0;
        const d = angleDeg(a.points[1], a.points[0], a.points[2], o);
        const mid = start + diff / 2;
        pill(ctx, P[0][0] + Math.cos(mid) * (rad + 10 * k) - (Math.cos(mid) < 0 ? (a.label ? 52 + a.label.length * 8 : 52) * k : 0), P[0][1] + Math.sin(mid) * (rad + 12 * k), `${a.label ? a.label + ' ' : ''}${fmtNum(d)}°`, k);
      }
      break;
    }
    case 'degree': {
      if (!P[1]) break;
      line(P[0], P[1]);
      ctx.save(); ctx.setLineDash([6 * k, 5 * k]); ctx.lineWidth = Math.max(1, lw * 0.6);
      const len = Math.max(40 * k, Math.abs(P[1][0] - P[0][0]));
      line(P[0], [P[0][0] + (P[1][0] >= P[0][0] ? len : -len), P[0][1]]);
      ctx.restore(); ctx.shadowBlur = 0;
      pill(ctx, P[0][0] + 8 * k, P[0][1] + 18 * k, `${a.label ? a.label + ' ' : ''}${fmtNum(degreeFromHorizontal(a.points[0], a.points[1], o))}°`, k);
      break;
    }
    case 'circle': {
      if (!P[1]) break;
      const rr = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]);
      ctx.beginPath(); ctx.arc(P[0][0], P[0][1], rr, 0, Math.PI * 2); ctx.stroke();
      break;
    }
    case 'box': if (P[1]) { ctx.beginPath(); ctx.rect(P[0][0], P[0][1], P[1][0] - P[0][0], P[1][1] - P[0][1]); ctx.stroke(); } break;
    case 'free': {
      if (P.length < 2) break;
      ctx.beginPath(); ctx.moveTo(...P[0]);
      for (let i = 1; i < P.length; i++) ctx.lineTo(...P[i]);
      ctx.stroke();
      break;
    }
    case 'text': {
      const fs = Math.max(14, 20 * k) * ((a.thickness || 4) / 4 * 0.5 + 0.75);
      ctx.font = `700 ${fs}px system-ui, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.shadowBlur = 0; ctx.lineWidth = Math.max(3, fs / 5); ctx.strokeStyle = a.color === '#0F141A' ? '#fff' : 'rgba(15,20,26,.9)';
      ctx.strokeText(a.text || '', P[0][0], P[0][1]);
      ctx.fillText(a.text || '', P[0][0], P[0][1]);
      break;
    }
    case 'ruler': {
      if (!P[1]) break;
      line(P[0], P[1]);
      const ang = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]), t = 7 * k + lw;
      for (const p of [P[0], P[1]]) line([p[0] + Math.sin(ang) * t, p[1] - Math.cos(ang) * t], [p[0] - Math.sin(ang) * t, p[1] + Math.cos(ang) * t]);
      ctx.shadowBlur = 0;
      const mid = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2];
      let label;
      if (a.is_reference) label = `Referencia ${fmtNum(a.real_length, a.real_length % 1 ? 1 : 0)} ${a.unit || 'cm'}`;
      else {
        const len = rulerLength(a.points[0], a.points[1], o, o.calib);
        label = len == null ? 'Calibra la regla' : `${fmtNum(len, len < 10 ? 1 : 0)} ${o.calib.unit || 'cm'}`;
      }
      pill(ctx, mid[0] + 8 * k, mid[1] - 16 * k, label, k);
      break;
    }
  }
  ctx.restore();
}

export function renderAll(ctx, list, o) { for (const a of list) if (a) renderAnnotation(ctx, a, o); }

// Interacción con el dedo / ratón para crear anotaciones.
export class DrawController {
  constructor(canvas, { getRect, getStyle, onDraft, onCommit, onText }) {
    this.c = canvas; this.getRect = getRect; this.getStyle = getStyle;
    this.onDraft = onDraft; this.onCommit = onCommit; this.onText = onText;
    this.draft = null; this.phase = 0; this.active = false;
    this._down = this._down.bind(this); this._move = this._move.bind(this); this._up = this._up.bind(this);
    canvas.addEventListener('pointerdown', this._down);
    canvas.addEventListener('pointermove', this._move);
    canvas.addEventListener('pointerup', this._up);
    canvas.addEventListener('pointercancel', () => this.cancel());
  }
  enable(on) { this.active = on; this.c.style.pointerEvents = on ? 'auto' : 'none'; this.c.style.touchAction = on ? 'none' : 'auto'; if (!on) this.cancel(); }
  cancel() { this.draft = null; this.phase = 0; this.onDraft(null); }
  _pt(e) {
    const b = this.c.getBoundingClientRect(), r = this.getRect();
    const x = (e.clientX - b.left - r.x) / r.w, y = (e.clientY - b.top - r.y) / r.h;
    return [Math.min(1.2, Math.max(-0.2, x)), Math.min(1.2, Math.max(-0.2, y))];
  }
  _down(e) {
    if (!this.active) return;
    e.preventDefault();
    try { this.c.setPointerCapture(e.pointerId); } catch (er) { /* puntero ya suelto */ }
    const p = this._pt(e), st = this.getStyle();
    if (st.tool === 'angle' && this.phase === 1 && this.draft) {
      this.draft.points[2] = p; this.dragging = true; this.onDraft(this.draft); return;
    }
    this.dragging = true;
    this.draft = { tool: st.tool, color: st.color, thickness: st.thickness, points: st.tool === 'free' ? [p] : [p, p] };
    this.onDraft(this.draft);
  }
  _move(e) {
    if (!this.active || !this.dragging || !this.draft) return;
    const p = this._pt(e);
    const d = this.draft;
    if (d.tool === 'free') {
      const last = d.points[d.points.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.004) d.points.push(p);
    } else if (d.tool === 'angle' && this.phase === 1) d.points[2] = p;
    else d.points[1] = p;
    this.onDraft(d);
  }
  async _up(e) {
    if (!this.active || !this.dragging || !this.draft) return;
    this.dragging = false;
    const d = this.draft;
    const tiny = d.points.length >= 2 && Math.hypot(d.points[1][0] - d.points[0][0], d.points[1][1] - d.points[0][1]) < 0.01;
    if (d.tool === 'text') {
      this.draft = null; this.onDraft(null);
      const text = await this.onText();
      if (text && text.trim()) this.onCommit({ ...d, points: [d.points[0]], text: text.trim() });
      return;
    }
    if (d.tool === 'angle') {
      if (this.phase === 0) {
        if (tiny) { this.cancel(); return; }
        this.phase = 1; return;          // falta el segundo brazo
      }
      this.phase = 0; this.draft = null; this.onDraft(null);
      this.onCommit(d); return;
    }
    if (d.tool !== 'free' && tiny) { this.cancel(); return; }
    if (d.tool === 'free' && d.points.length < 3) { this.cancel(); return; }
    this.draft = null; this.onDraft(null);
    this.onCommit(d);
  }
}
