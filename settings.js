// S25 Ajustes: espacio, copias de seguridad y autoría.
import { storageInfo } from './db.js';
import { esc, toast, fmtBytes, shareFile, confirmSheet, sheet, actions } from './ui.js';
import { icon } from './icons.js';
import { exportFull, exportDataOnly, restore, backupStatus } from './backup.js';
import { session, logout, STATS_URL } from './acceso.js';

export const APP_VERSION = '2.3.0';
const stamp = () => new Date().toISOString().slice(0, 10);

// Copia completa (o de un deportista) con barra de progreso y botón para guardarla/compartirla.
export async function backupFlow({ athleteId = null, name = '' } = {}) {
  let setP, finish;
  sheet(`<div class="pad stack" data-box>
      <h2 class="t-lg">Preparando la copia…</h2>
      <div class="progress"><span data-bar style="width:0%"></span></div>
      <span class="t-sm t-muted num" data-pct>0 %</span></div>`,
    (el, close) => {
      setP = p => { el.querySelector('[data-bar]').style.width = (p * 100) + '%'; el.querySelector('[data-pct]').textContent = Math.round(p * 100) + ' %'; };
      finish = (html, bind) => { el.querySelector('[data-box]').innerHTML = html; bind?.(el, close); };
    }, { label: 'Copia de seguridad' });
  try {
    const res = await exportFull({ athleteId, onProgress: p => setP?.(p) });
    const slug = athleteId ? '_' + name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '') : '';
    const file = `lab-curling_copia${slug}_${stamp()}.zip`;
    finish(`<h2 class="t-lg">Copia lista</h2>
      <p class="t-muted" style="margin:0">${res.videos === 1 ? '1 vídeo' : res.videos + ' vídeos'} · ${fmtBytes(res.size)}. Guárdala fuera del móvil: en <strong>Archivos → iCloud Drive</strong>, Google Drive o tu ordenador.</p>
      <div class="sheet__buttons"><button class="btn btn--secondary" data-close>Cerrar</button><button class="btn btn--primary" data-save>${icon('download')}Guardar copia</button></div>`,
      (el, close) => {
        el.querySelector('[data-close]').onclick = () => close();
        el.querySelector('[data-save]').onclick = async () => {
          const r = await shareFile(res.blob, file);
          if (r === 'downloaded') toast('Copia descargada', { type: 'success' });
          if (r !== 'cancelled') close();
        };
      });
  } catch (e) {
    console.error(e);
    finish?.(`<h2 class="t-lg">No se ha podido hacer la copia</h2><p class="t-muted" style="margin:0">${esc(e.message || e)}</p>
      <div class="sheet__buttons"><button class="btn btn--primary" data-close>Cerrar</button></div>`, (el, close) => { el.querySelector('[data-close]').onclick = () => close(); });
  }
}

export function restoreFlow(after) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.zip,.json,application/zip,application/json';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (!await confirmSheet('¿Restaurar esta copia?', `${f.name} (${fmtBytes(f.size)}). Se añadirá lo que contiene; lo que ya tienes no se borra. Si un vídeo ya existe, se sustituye por el de la copia.`, { ok: 'Restaurar' })) return;
    toast('Restaurando…', { ms: 2500 });
    try {
      const r = await restore(f);
      toast(`Copia restaurada: ${r.athletes} deportistas, ${r.videos} vídeos${r.full ? '' : ' (sin archivos de vídeo)'}`, { type: 'success', ms: 6000 });
      after?.();
    } catch (e) {
      console.error(e);
      toast(e.name === 'QuotaExceededError' ? 'No hay espacio suficiente en el móvil para esta copia.' : (e.message || 'Este archivo no es una copia válida.'), { type: 'error', ms: 6000 });
    }
  };
  inp.click();
}

export async function renderSettings() {
  const root = document.getElementById('app');
  const draw = async () => {
    const [st, bk] = await Promise.all([storageInfo(), backupStatus()]);
    const pct = st.quota ? Math.min(100, st.usage / st.quota * 100) : 0;
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const ses = session();
    const lastTxt = bk.last ? (bk.days === 0 ? 'hoy' : bk.days === 1 ? 'ayer' : `hace ${bk.days} días`) : 'nunca';
    root.innerHTML = `
      <header class="header">
        <a class="ibtn" href="#/" aria-label="Volver">${icon('chevron-left')}</a>
        <h1 class="t-lg header__title">Ajustes</h1>
      </header>
      <main class="content pad stack">
        <section class="card">
          <h2 class="t-sm" style="margin:0;font-weight:700">Dónde se guarda todo</h2>
          <p class="t-xs t-muted" style="margin:0">Todo lo que haces (deportistas, vídeos, dibujos, marcas, notas y comentarios) se guarda <strong>al momento en este dispositivo</strong>, sin botón de guardar y sin internet. La cuenta solo sirve para entrar: tus vídeos y datos no se envían a ningún sitio.</p>
          <span class="t-xs ${st.persisted ? '' : 't-muted'}">${st.persisted ? '✓ Almacenamiento protegido: el navegador no lo borrará por falta de uso.' : standalone ? 'El navegador podría borrar datos si el móvil se queda sin espacio.' : 'Añade la app a la pantalla de inicio para que el navegador no borre tus datos.'}</span>
        </section>
        <section class="card meter ${pct > 80 ? 'is-warn' : ''}">
          <h2 class="t-sm" style="margin:0;font-weight:700">Espacio usado</h2>
          <div class="progress"><span style="width:${pct}%"></span></div>
          <span class="t-xs t-muted">${st.quota ? `${fmtBytes(st.usage)} de unos ${fmtBytes(st.quota)} disponibles para la app.` : 'Este navegador no informa del espacio.'}</span>
        </section>
        <section class="card">
          <h2 class="t-sm" style="margin:0;font-weight:700">Cuenta</h2>
          <span class="t-sm">${ses ? `Sesión: ${esc(ses.email)}` : 'Sin sesión'}</span>
          <p class="t-xs t-muted" style="margin:0">La misma cuenta sirve para Lab Curling y Stats Curling. ${ses?.admin ? 'Las solicitudes de acceso se aprueban en Stats Curling, en «Usuarios (administrador)».' : ''}</p>
          <div class="wrap">${ses?.admin ? `<a class="btn btn--secondary btn--sm" href="${STATS_URL}">${icon('users')}Gestionar usuarios en Stats Curling</a>` : `<a class="btn btn--secondary btn--sm" href="${STATS_URL}">${icon('chart-column')}Abrir Stats Curling</a>`}${ses ? `<button class="btn btn--ghost btn--sm" data-logout>${icon('log-out')}Cerrar sesión</button>` : ''}</div>
        </section>
        <section class="card ${bk.due ? 'card--warn' : ''}">
          <h2 class="t-sm" style="margin:0;font-weight:700">Copia de seguridad</h2>
          <p class="t-xs t-muted" style="margin:0">Si borras la app, cambias de móvil o lo pierdes, solo recuperarás lo que esté en una copia. Haz una cada semana o tras cada concentración.</p>
          <span class="t-sm" style="font-weight:700">Última copia completa: ${lastTxt}</span>
          <div class="stack" style="gap:8px">
            <button class="btn btn--primary btn--block" data-full>${icon('save')}Copia completa (con vídeos)</button>
            <div class="wrap">
              <button class="btn btn--secondary" data-restore>${icon('upload')}Restaurar copia</button>
              <button class="btn btn--ghost btn--sm" data-dataonly>Solo datos, sin vídeos</button>
            </div>
          </div>
          <p class="t-xs t-muted" style="margin:0">También puedes copiar un solo deportista desde su menú ⋮.</p>
        </section>
        <section class="card">
          <h2 class="t-sm" style="margin:0;font-weight:700">Acerca de</h2>
          <p class="t-xs t-muted" style="margin:0">Lab Curling · versión ${APP_VERSION}<br>Biomecánica de la salida, viaje de la piedra y análisis de partido. App hermana de Stats Curling. Tipografía del sistema. Iconos Lucide (ISC). Exportación con mp4-muxer (MIT). Análisis con IA: MediaPipe de Google (Apache 2.0), dentro del móvil.</p>
          <p class="t-xs" style="margin:0;font-weight:700">© 2026 Mikel Unanue. Todos los derechos reservados. Prohibido compartir esta aplicación, su enlace o sus documentos sin el consentimiento del autor.</p>
        </section>
      </main>`;
    const lo = root.querySelector('[data-logout]');
    if (lo) lo.onclick = async () => { if (await confirmSheet('¿Cerrar la sesión?', 'Tus vídeos y análisis se quedan en este dispositivo. Para volver a entrar necesitarás conexión a internet.', { ok: 'Cerrar sesión' })) logout(); };
    root.querySelector('[data-full]').onclick = async () => { await backupFlow(); draw(); };
    root.querySelector('[data-restore]').onclick = () => restoreFlow(draw);
    root.querySelector('[data-dataonly]').onclick = async () => {
      const r = await shareFile(await exportDataOnly(), `lab-curling_datos_${stamp()}.json`);
      if (r !== 'cancelled') toast('Copia de datos guardada (sin vídeos)', { type: 'success' });
    };
  };
  await draw();
}
