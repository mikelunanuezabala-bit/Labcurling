// Utilidades de interfaz: avisos, hojas inferiores, confirmaciones y formatos.
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function initials(name) {
  return (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
}

const DF = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short' });
const DS = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
export const fmtDay = iso => { const s = DF.format(new Date(iso)); return s.charAt(0).toUpperCase() + s.slice(1); };
export const fmtShort = iso => DS.format(new Date(iso));
export function fmtDur(ms) {
  const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export function fmtTime(sec) {
  if (!isFinite(sec)) sec = 0;
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0').replace('.', ',')}`;
}
export function fmtBytes(b) {
  if (b > 1e9) return (b / 1e9).toFixed(1).replace('.', ',') + ' GB';
  if (b > 1e6) return Math.round(b / 1e6) + ' MB';
  return Math.round(b / 1e3) + ' KB';
}

// ---------- Avisos ----------
let toastHost;
export function toast(msg, { type = 'info', action, onAction, ms = 4000 } = {}) {
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'toast-host';
    document.body.appendChild(toastHost);
  }
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `${icon(type === 'error' ? 'triangle-alert' : type === 'success' ? 'check' : 'info')}<span>${esc(msg)}</span>` +
    (action ? `<button class="toast__action">${esc(action)}</button>` : '');
  if (action) el.querySelector('button').onclick = () => { onAction?.(); el.remove(); };
  toastHost.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

// ---------- Hoja inferior ----------
// content: string HTML. setup(el, close) para enlazar eventos. Devuelve una promesa con el valor de close(v).
export function sheet(content, setup, { label = 'Opciones' } = {}) {
  return new Promise(resolve => {
    const prevFocus = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'sheet-backdrop';
    wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1"><div class="sheet__grip"></div>${content}</div>`;
    document.body.appendChild(wrap);
    const panel = wrap.firstElementChild;
    requestAnimationFrame(() => wrap.classList.add('is-open'));
    let done = false;
    const close = v => {
      if (done) return; done = true;
      wrap.classList.remove('is-open');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => wrap.remove(), 200);
      prevFocus?.focus?.();
      resolve(v);
    };
    const onKey = e => {
      if (e.key === 'Escape') close(undefined);
      if (e.key === 'Tab') {
        const f = $$('button, input, select, textarea, a[href]', panel).filter(x => !x.disabled);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    // Un doble toque en el botón que abrió la hoja no debe cerrarla: se ignoran los toques en el fondo durante 400 ms
    const openedAt = performance.now();
    wrap.addEventListener('click', e => { if (e.target === wrap && performance.now() - openedAt > 400) close(undefined); });
    setup?.(panel, close);
    const first = panel.querySelector('input, select, textarea') || panel.querySelector('button');
    (first || panel).focus({ preventScroll: true });   // al instante: no se pierde lo primero que se teclea
  });
}

// Lista de acciones: [{id, label, icon, danger}]
export function actions(title, items) {
  const html = `<h2 class="t-lg sheet__title">${esc(title)}</h2>` + items.map(i =>
    `<button class="sheet__item ${i.danger ? 'sheet__item--danger' : ''}" data-id="${i.id}">${icon(i.icon)}${esc(i.label)}</button>`).join('');
  return sheet(html, (el, close) => {
    el.addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) close(b.dataset.id); });
  }, { label: title });
}

export function confirmSheet(title, text, { ok = 'Aceptar', danger = false } = {}) {
  const html = `<div class="pad stack"><h2 class="t-lg">${esc(title)}</h2>${text ? `<p class="t-muted" style="margin:0">${esc(text)}</p>` : ''}
    <div class="sheet__buttons"><button class="btn btn--secondary" data-v="0">Cancelar</button><button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-v="1">${esc(ok)}</button></div></div>`;
  return sheet(html, (el, close) => {
    el.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) close(b.dataset.v === '1'); });
  }, { label: title }).then(v => !!v);
}

// "30,5", "30.5", " 1.234,5 " → número; cualquier otra cosa → NaN
export function parseDecimal(v) {
  let t = String(v ?? '').trim().replace(/\s/g, '');
  if (!t) return NaN;
  if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else t = t.replace(',', '.');
  return /^-?\d+(\.\d*)?$/.test(t) ? parseFloat(t) : NaN;
}

// Formulario sencillo. fields: [{name, label, type, value, options, min, step, hint}]
export function fieldSheet(title, fields, { ok = 'Guardar', validate } = {}) {
  const f = fields.map(x => {
    const id = 'f-' + x.name;
    let input;
    if (x.type === 'select') input = `<select class="input" id="${id}" name="${x.name}">${x.options.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(x.value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
    else if (x.type === 'checkbox') return `<label class="check"><input type="checkbox" name="${x.name}" ${x.value ? 'checked' : ''}> ${esc(x.label)}</label>`;
    // Los números van en un campo de texto con teclado decimal: así se acepta la coma española (30,5)
    else if (x.type === 'number') input = `<input class="input" id="${id}" name="${x.name}" type="text" inputmode="decimal" value="${esc(x.value ?? '')}" autocomplete="off" spellcheck="false">`;
    else input = `<input class="input" id="${id}" name="${x.name}" type="${x.type || 'text'}" value="${esc(x.value ?? '')}" autocomplete="off">`;
    return `<div class="field" data-field="${x.name}"><label for="${id}">${esc(x.label)}</label>${input}${x.hint ? `<span class="t-xs t-muted">${esc(x.hint)}</span>` : ''}<span class="field__error" hidden></span></div>`;
  }).join('');
  const html = `<form class="pad stack" novalidate><h2 class="t-lg">${esc(title)}</h2>${f}
    <div class="sheet__buttons"><button type="button" class="btn btn--secondary" data-cancel>Cancelar</button><button type="submit" class="btn btn--primary">${esc(ok)}</button></div></form>`;
  return sheet(html, (el, close) => {
    const form = el.querySelector('form');
    el.querySelector('[data-cancel]').onclick = () => close(undefined);
    form.onsubmit = e => {
      e.preventDefault();
      const data = {};
      fields.forEach(x => {
        const inp = form.elements[x.name];
        data[x.name] = x.type === 'checkbox' ? inp.checked : x.type === 'number' ? parseDecimal(inp.value) : inp.value;
      });
      const errs = validate ? validate(data) || {} : {};
      let bad = false;
      $$('.field', form).forEach(fd => {
        const msg = errs[fd.dataset.field];
        fd.classList.toggle('is-error', !!msg);
        const s = fd.querySelector('.field__error'); s.hidden = !msg; s.textContent = msg || '';
        if (msg && !bad) { bad = true; fd.querySelector('input,select')?.focus(); }
      });
      if (!bad) close(data);
    };
  }, { label: title });
}

export function emptyState(ic, title, text, buttonsHtml = '') {
  return `<div class="empty">${icon(ic)}<h2 class="t-lg">${esc(title)}</h2><p>${esc(text)}</p>${buttonsHtml}</div>`;
}

// Compartir un archivo; si el navegador no puede, se descarga.
export async function shareFile(blob, name) {
  const file = new File([blob], name, { type: blob.type || 'video/mp4' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    }
  } catch (e) {
    if (e.name === 'AbortError') return 'cancelled';
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return 'downloaded';
}
