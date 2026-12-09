// Acceso con cuenta, igual que en Stats Curling: mismo proyecto de Firebase («stats-curling»), misma lista de
// usuarios y misma aprobación. Una cuenta aprobada sirve para las dos apps, y como están en la misma dirección
// (mikelunanuezabala-bit.github.io), si ya has entrado en una, en la otra entras sin volver a escribir nada.
// Solo viaja la cuenta: los vídeos, análisis y datos se quedan en el dispositivo.
// Tras la primera entrada aprobada, la app abre también sin internet.
const FB = 'https://www.gstatic.com/firebasejs/10.14.1/';
const CFG = { apiKey: 'AIzaSyBgCKT-l02SUBqXum4NTpPwTS7MjQNrjMY', authDomain: 'stats-curling.firebaseapp.com', projectId: 'stats-curling', storageBucket: 'stats-curling.firebasestorage.app', messagingSenderId: '552928708878', appId: '1:552928708878:web:1b62affd94e10cb04bef5f' };
export const ADMIN = 'mikel.unanue.zabala@gmail.com';
const KEY = 'labCurlingAuth';
export const STATS_URL = '../Statscurling/';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function session() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
const clearCache = () => { try { localStorage.removeItem(KEY); } catch (e) { /* sin almacenamiento */ } };
let FBX = null, REG = null, onChange = () => {};
export function onSession(f) { onChange = f; }

const PRIV = `<details class="gate__priv"><summary>Aviso de privacidad</summary><div>
<p><b>Responsable:</b> Mikel Unanue Zabala · ${ADMIN}</p>
<p><b>Para qué:</b> gestionar las cuentas de acceso a Lab Curling y Stats Curling (la misma cuenta sirve para las dos) y saber quién usa las aplicaciones.</p>
<p><b>Qué datos:</b> nombre y apellidos, club o federación, función, correo electrónico, fecha de alta y fecha del último acceso. Los vídeos, análisis, partidos y estadísticas <b>no</b> se envían: se quedan solo en tu dispositivo.</p>
<p><b>Base legal:</b> tu consentimiento, que das al marcar la casilla y puedes retirar cuando quieras.</p>
<p><b>Dónde:</b> en Google Firebase (base de datos en la Unión Europea). El inicio de sesión lo gestiona Google, que puede tratar datos fuera de la UE con las garantías previstas en el RGPD.</p>
<p><b>Cuánto tiempo:</b> mientras tengas cuenta. Si pides la baja, se borran tus datos.</p>
<p><b>Tus derechos:</b> acceso, rectificación, supresión, oposición, limitación y portabilidad, escribiendo al correo de arriba. También puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).</p>
<p>No se ceden datos a terceros ni se usan con fines comerciales.</p></div></details>`;
const ROLES = ['Técnico/a', 'Jugador/a', 'Estadístico/a', 'Otro'];
const profFields = p => `
  <div class="field"><label for="${p}-name">Nombre y apellidos</label><input class="input" id="${p}-name" autocomplete="name"></div>
  <div class="field"><label for="${p}-club">Club o federación</label><input class="input" id="${p}-club" placeholder="Ej.: FEDHIELO"></div>
  <div class="field"><label for="${p}-role">Función</label><select class="input" id="${p}-role"><option value="">Función…</option>${ROLES.map(r => `<option>${r}</option>`).join('')}</select></div>`;

function build() {
  if (document.getElementById('gate')) return;
  const g = document.createElement('div');
  g.id = 'gate'; g.className = 'gate'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true'); g.setAttribute('aria-labelledby', 'gate-title');
  g.innerHTML = `<div class="gate__in">
    <div class="gate__head"><img src="icon-v2-192.png" alt=""><div><h1 class="t-lg" id="gate-title" style="margin:0">Lab Curling</h1><span class="t-sm t-muted">Acceso con cuenta</span></div></div>
    <div data-v="load" class="gate__v"><p class="t-sm" data-loadm role="status">Comprobando tu acceso…</p></div>
    <div data-v="login" class="gate__v" hidden>
      <button class="btn btn--secondary btn--block" data-google><b aria-hidden="true">G</b> Entrar con Google</button>
      <p class="gate__or t-xs t-muted">o con tu correo</p>
      <div class="field"><label for="gl-mail">Correo electrónico</label><input class="input" id="gl-mail" type="email" autocomplete="email" inputmode="email"></div>
      <div class="field"><label for="gl-pass">Contraseña</label><input class="input" id="gl-pass" type="password" autocomplete="current-password"></div>
      <button class="btn btn--primary btn--block" data-login>Entrar</button>
      <p class="t-sm" style="margin:0"><a href="#" data-forgot>¿Has olvidado la contraseña?</a></p>
      <p class="t-sm" style="margin:0">¿Aún no tienes cuenta? <a href="#" data-toreg>Solicitar acceso</a></p>
      <p class="t-xs t-muted" style="margin:0">La misma cuenta de Stats Curling sirve aquí.</p>
    </div>
    <div data-v="reg" class="gate__v" hidden>
      <h2 class="t-base" style="margin:0;font-weight:700">Solicitar acceso</h2>
      <p class="t-xs t-muted" style="margin:0">Tu cuenta quedará pendiente hasta que el administrador la apruebe. Servirá para Lab Curling y Stats Curling.</p>
      <button class="btn btn--secondary btn--block" data-google><b aria-hidden="true">G</b> Solicitar con mi cuenta de Google</button>
      <p class="gate__or t-xs t-muted">o con correo y contraseña</p>
      ${profFields('gr')}
      <div class="field"><label for="gr-mail">Correo electrónico</label><input class="input" id="gr-mail" type="email" autocomplete="email" inputmode="email"></div>
      <div class="field"><label for="gr-pass">Contraseña (mínimo 6 caracteres)</label><input class="input" id="gr-pass" type="password" autocomplete="new-password"></div>
      <label class="check"><input type="checkbox" id="gr-ok"> He leído y acepto el aviso de privacidad</label>${PRIV}
      <button class="btn btn--primary btn--block" data-reg>Enviar solicitud</button>
      <p class="t-sm" style="margin:0"><a href="#" data-tologin>← Volver a entrar</a></p>
    </div>
    <div data-v="prof" class="gate__v" hidden>
      <h2 class="t-base" style="margin:0;font-weight:700">Completa tu solicitud</h2>
      <p class="t-xs t-muted" style="margin:0">Cuenta: <b data-pmail></b></p>
      ${profFields('gp')}
      <label class="check"><input type="checkbox" id="gp-ok"> He leído y acepto el aviso de privacidad</label>${PRIV}
      <button class="btn btn--primary btn--block" data-prof>Enviar solicitud</button>
      <button class="btn btn--ghost btn--block" data-out>Salir</button>
    </div>
    <div data-v="wait" class="gate__v" hidden>
      <div class="card"><strong>Solicitud pendiente de aprobación</strong><span class="t-sm">Cuenta: <span data-wmail></span></span><span class="t-sm">Cuando el administrador la apruebe, podrás entrar. Vuelve a abrir la app o pulsa «Comprobar de nuevo».</span></div>
      <button class="btn btn--primary btn--block" data-again>Comprobar de nuevo</button>
      <button class="btn btn--ghost btn--block" data-out>Salir</button>
    </div>
    <div data-v="no" class="gate__v" hidden>
      <div class="card"><strong data-not></strong></div>
      <p class="t-xs t-muted" style="margin:0">Si crees que es un error, escribe a ${ADMIN}.</p>
      <button class="btn btn--ghost btn--block" data-out>Salir</button>
    </div>
    <p class="gate__msg t-sm" data-msg role="alert"></p>
    <p class="t-xs t-muted" style="margin:18px 0 0">© 2026 Mikel Unanue. Todos los derechos reservados. Prohibido compartir esta aplicación, su enlace o sus documentos sin el consentimiento del autor.</p>
  </div>`;
  document.body.appendChild(g);
  const q = s => g.querySelector(s), on = (s, f) => g.querySelectorAll(s).forEach(b => { b.onclick = e => { e.preventDefault(); f.call(b, e); }; });
  on('[data-toreg]', () => view('reg'));
  on('[data-tologin]', () => view('login'));
  on('[data-google]', google);
  on('[data-login]', async function () { msg(''); this.disabled = true; try { const { A } = await fb(); await A.signInWithEmailAndPassword(FBX.auth, q('#gl-mail').value.trim(), q('#gl-pass').value); } catch (e) { msg(errTxt(e)); } this.disabled = false; });
  on('[data-forgot]', async () => {
    const m = q('#gl-mail').value.trim();
    if (!m) { msg('Escribe tu correo arriba y vuelve a pulsar «¿Has olvidado la contraseña?».'); return; }
    try { const { A } = await fb(); await A.sendPasswordResetEmail(FBX.auth, m); msg('Te hemos enviado un correo para crear una contraseña nueva (mira también en spam).', true); } catch (e) { msg(errTxt(e)); }
  });
  on('[data-reg]', async function () {
    msg(''); const d = form('gr'); if (!d) return;
    const m = q('#gr-mail').value.trim(), pw = q('#gr-pass').value;
    if (pw.length < 6) { msg('La contraseña debe tener al menos 6 caracteres.'); return; }
    this.disabled = true; REG = d;
    try { const { A } = await fb(); await A.createUserWithEmailAndPassword(FBX.auth, m, pw); } catch (e) { REG = null; msg(errTxt(e)); }
    this.disabled = false;
  });
  on('[data-prof]', async function () { msg(''); const d = form('gp'); if (!d) return; this.disabled = true; try { await profile(FBX.auth.currentUser, d); await check(FBX.auth.currentUser); } catch (e) { msg(errTxt(e)); } this.disabled = false; });
  on('[data-again]', () => check(FBX?.auth.currentUser));
  on('[data-out]', logout);
}
function view(v, text) {
  build();
  const g = document.getElementById('gate');
  g.hidden = false; document.body.classList.add('has-gate');
  g.querySelectorAll('.gate__v').forEach(d => { d.hidden = d.dataset.v !== v; });
  if (v === 'no') g.querySelector('[data-not]').textContent = text || '';
  if (v === 'load') g.querySelector('[data-loadm]').textContent = text || 'Comprobando tu acceso…';
  msg(v === 'no' || v === 'load' ? '' : text || '');
  const first = g.querySelector(`[data-v="${v}"] input, [data-v="${v}"] button`);
  if (first && v !== 'load') setTimeout(() => first.focus({ preventScroll: true }), 0);
}
function hide() { const g = document.getElementById('gate'); if (g) g.hidden = true; document.body.classList.remove('has-gate'); }
function msg(t, ok) { const e = document.querySelector('#gate [data-msg]'); if (e) { e.textContent = t || ''; e.classList.toggle('is-ok', !!ok); } }
function form(p) {
  const v = id => document.getElementById(id).value.trim();
  const d = { name: v(p + '-name'), club: v(p + '-club'), role: document.getElementById(p + '-role').value };
  if (!d.name || !d.club || !d.role) { msg('Rellena nombre, club o federación y función.'); return null; }
  if (!document.getElementById(p + '-ok').checked) { msg('Para continuar, acepta el aviso de privacidad.'); return null; }
  return d;
}
const errTxt = e => ({
  'auth/invalid-credential': 'Correo o contraseña incorrectos.', 'auth/wrong-password': 'Correo o contraseña incorrectos.', 'auth/user-not-found': 'No hay ninguna cuenta con ese correo.', 'auth/invalid-email': 'El correo no es válido.',
  'auth/email-already-in-use': 'Ya existe una cuenta con ese correo. Entra con él o recupera la contraseña.', 'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.', 'auth/network-request-failed': 'Sin conexión a internet. Inténtalo cuando tengas conexión.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.', 'auth/popup-closed-by-user': 'Has cerrado la ventana de Google antes de terminar.', 'sin-conexion': 'Para entrar necesitas conexión a internet.'
})[e && e.code] || ('No se ha podido completar (' + (e && e.code || e) + ').');

// Firebase se carga solo cuando hace falta (y solo con internet)
async function fb() {
  if (FBX) return FBX;
  let mods;
  try { mods = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => import(FB + f))); } catch (e) { const err = new Error('sin conexión'); err.code = 'sin-conexion'; throw err; }
  const [P, A, F] = mods, app = P.initializeApp(CFG), auth = A.getAuth(app);
  auth.languageCode = 'es';
  FBX = { A, F, auth, db: F.getFirestore(app) };
  return FBX;
}
const isAdmin = u => !!u && u.email === ADMIN && u.emailVerified;
// Estados de la cuenta en Stats Curling: cualquier zona aprobada (Stats, Plan Nacional o las dos) da acceso a Lab Curling.
const OK_ST = ['approved', 'stats', 'statspend', 'bench', 'benchpend'], WAIT_ST = ['pending', 'pendbench'];
async function profile(u, d) {
  const { F, db } = FBX;
  await F.setDoc(F.doc(db, 'users', u.uid), { email: u.email, name: d.name, club: d.club, role: d.role, status: isAdmin(u) ? 'approved' : 'pending', createdAt: F.serverTimestamp(), lastSeen: F.serverTimestamp(), privacyAt: F.serverTimestamp() });
}
function enter(u, d) {
  try { localStorage.setItem(KEY, JSON.stringify({ uid: u.uid, email: u.email, name: d.name || '', status: 'approved', admin: isAdmin(u), ts: Date.now() })); } catch (e) { /* sin almacenamiento */ }
  hide(); onChange(session());
}
async function check(u) {
  if (!u) { clearCache(); onChange(null); view('login'); return; }
  const { F, db } = FBX;
  try {
    const ref = F.doc(db, 'users', u.uid);
    let s = await F.getDoc(ref);
    if (!s.exists()) {
      if (REG) { await profile(u, REG); REG = null; s = await F.getDoc(ref); }
      else if (isAdmin(u)) { await profile(u, { name: u.displayName || 'Administrador', club: '', role: 'Administrador' }); s = await F.getDoc(ref); }
      else { view('prof'); document.getElementById('gp-name').value = u.displayName || ''; document.querySelector('#gate [data-pmail]').textContent = u.email; return; }
    }
    const d = s.data();
    if (OK_ST.includes(d.status)) { enter(u, d); F.updateDoc(ref, { lastSeen: F.serverTimestamp() }).catch(() => {}); }
    else if (WAIT_ST.includes(d.status)) { clearCache(); onChange(null); view('wait'); document.querySelector('#gate [data-wmail]').textContent = u.email; }
    else { clearCache(); onChange(null); view('no', d.status === 'rejected' ? 'Tu solicitud no ha sido aprobada.' : 'Tu acceso está desactivado.'); }
  } catch (e) {
    const c = session();
    if (c && c.uid === u.uid && c.status === 'approved') enter(u, c);
    else view('login', 'No se ha podido comprobar tu acceso. Revisa la conexión a internet.');
  }
}
async function google() {
  msg('');
  try {
    const { A, auth } = await fb(), p = new A.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    try { await A.signInWithPopup(auth, p); }
    catch (e) { if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) await A.signInWithRedirect(auth, p); else msg(errTxt(e)); }
  } catch (e) { msg(errTxt(e)); }
}
export async function logout() {
  clearCache(); onChange(null);
  try { const { A, auth } = await fb(); await A.signOut(auth); } catch (e) { view('login'); }
}

// Arranque: si ya entraste antes con una cuenta aprobada, la app abre al momento (también sin internet)
// y se comprueba la cuenta por detrás; si no, se muestra la puerta.
export function startGate() {
  const c = session();
  if (!(c && c.status === 'approved')) view('load');
  const t = setTimeout(() => { if (!FBX && !(session()?.status === 'approved')) view('load', 'Para entrar la primera vez necesitas conexión a internet. Conéctate y vuelve a abrir la app.'); }, 12000);
  fb().then(({ A, auth }) => {
    clearTimeout(t);
    A.onAuthStateChanged(auth, check);
    A.getRedirectResult(auth).catch(e => msg(errTxt(e)));
  }).catch(() => {
    clearTimeout(t);
    if (!(session()?.status === 'approved')) view('load', 'Para entrar la primera vez necesitas conexión a internet. Conéctate y vuelve a abrir la app.');
  });
}
export { esc as _esc };
