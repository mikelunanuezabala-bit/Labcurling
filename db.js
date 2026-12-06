// Capa de datos local (IndexedDB). Todo se guarda en el dispositivo; nada sale a internet.
// Las firmas imitan las que tendría un servidor, para poder cambiar a la nube (fase 2) sin tocar pantallas.

const DB_NAME = 'biomecanica';
const DB_VERSION = 5;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = req.result, old = e.oldVersion;
      // Versión 2: notas y metadatos. Las migraciones solo añaden: nunca se borra nada al actualizar.
      if (old < 2) {
        const nt = db.createObjectStore('notes', { keyPath: 'id' });
        nt.createIndex('video_id', 'video_id');
        nt.createIndex('athlete_id', 'athlete_id');
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      // Versión 3: análisis automático del cuerpo con IA (uno por vídeo).
      if (old < 3) db.createObjectStore('poses', { keyPath: 'video_id' });
      // Versión 4: seguimiento de la piedra (uno por vídeo).
      if (old < 4) db.createObjectStore('stones', { keyPath: 'video_id' });
      // Versión 5: análisis de partido (partidos y tiros).
      if (old < 5) {
        db.createObjectStore('matches', { keyPath: 'id' });
        const sh = db.createObjectStore('shots', { keyPath: 'id' });
        sh.createIndex('match_id', 'match_id');
      }
      if (old >= 1) return;
      const ath = db.createObjectStore('athletes', { keyPath: 'id' });
      ath.createIndex('name', 'name');
      const vid = db.createObjectStore('videos', { keyPath: 'id' });
      vid.createIndex('athlete_id', 'athlete_id');
      vid.createIndex('recorded_at', 'recorded_at');
      db.createObjectStore('blobs');                    // clave = id de vídeo o de audio
      const ann = db.createObjectStore('annotations', { keyPath: 'id' });
      ann.createIndex('video_id', 'video_id');
      const mk = db.createObjectStore('markers', { keyPath: 'id' });
      mk.createIndex('video_id', 'video_id');
      db.createObjectStore('calibrations', { keyPath: 'video_id' });
      const vo = db.createObjectStore('voiceovers', { keyPath: 'id' });
      vo.createIndex('video_id', 'video_id');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); location.reload(); };   // otra pestaña tiene una versión nueva
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => console.warn('Cierra otras pestañas de la app para actualizar la base de datos.');
  });
  return dbp;
}

function tx(stores, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let out;
    Promise.resolve(fn(t)).then(v => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Operación cancelada'));
  }));
}
const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const now = () => new Date().toISOString();
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

function getAll(store, index, key) {
  return tx([store], 'readonly', t => {
    const s = t.objectStore(store);
    return req2p(index ? s.index(index).getAll(key) : s.getAll());
  });
}
function get(store, key) { return tx([store], 'readonly', t => req2p(t.objectStore(store).get(key))); }
function put(store, val, key) { return tx([store], 'readwrite', t => { t.objectStore(store).put(val, key); return val; }); }
function del(store, key) { return tx([store], 'readwrite', t => { t.objectStore(store).delete(key); }); }

// ---------- Deportistas ----------
export const athletes = {
  async list({ includeArchived = true } = {}) {
    const all = await getAll('athletes');
    return all.filter(a => includeArchived || !a.archived)
      .sort((a, b) => (a.archived - b.archived) || a.name.localeCompare(b.name, 'es'));
  },
  get: id => get('athletes', id),
  async save(data) {
    const prev = data.id ? await get('athletes', data.id) : null;
    const rec = { handedness: 'right', category: '', notes: '', archived: false, created_at: now(), ...prev, ...data, updated_at: now() };
    rec.id = rec.id || uid();
    rec.name = (rec.name || '').trim();
    if (!rec.name) throw new Error('El nombre es obligatorio.');
    return put('athletes', rec);
  },
  async remove(id) {
    try { localStorage.removeItem('note-draft:athlete:' + id); } catch (e) {}
    const vids = await getAll('videos', 'athlete_id', id);
    for (const v of vids) await videos.purge(v.id);
    const nts = await getAll('notes', 'athlete_id', id);
    await tx(['athletes', 'notes'], 'readwrite', t => { t.objectStore('athletes').delete(id); nts.forEach(n => t.objectStore('notes').delete(n.id)); });
  }
};

// ---------- Vídeos ----------
export const videos = {
  async list({ athleteId, reference, trashed = false, kind = 'salida' } = {}) {
    let all = athleteId ? await getAll('videos', 'athlete_id', athleteId) : await getAll('videos');
    all = all.filter(v => !!v.deleted_at === trashed && (v.kind || 'salida') === kind);   // los vídeos de partido van aparte
    if (reference !== undefined) all = all.filter(v => !!v.is_reference === reference);
    return all.sort((a, b) => (b.recorded_at || '').localeCompare(a.recorded_at || ''));
  },
  get: id => get('videos', id),
  async create(meta, blob) {
    const rec = {
      id: uid(), athlete_id: null, title: '', tags: [], fps: 30, duration_ms: 0, width: 0, height: 0,
      source: 'imported', is_reference: false, starred: false, deleted_at: null,
      recorded_at: now(), created_at: now(), ...meta, updated_at: now()
    };
    await tx(['videos', 'blobs'], 'readwrite', t => {
      t.objectStore('videos').put(rec);
      t.objectStore('blobs').put(blob, rec.id);
    });
    return rec;
  },
  // Leer y escribir en la MISMA transacción: dos guardados a la vez (p. ej. posición del vídeo y mover de deportista)
  // no se pisan, porque IndexedDB ejecuta las transacciones de escritura de una en una.
  update(id, changes) {
    return tx(['videos'], 'readwrite', t => new Promise((resolve, reject) => {
      const st = t.objectStore('videos');
      const r = st.get(id);
      r.onsuccess = () => {
        if (!r.result) { reject(new Error('El vídeo no existe.')); t.abort(); return; }
        const rec = { ...r.result, ...changes, updated_at: now() };
        st.put(rec); resolve(rec);
      };
    }));
  },
  blob: id => get('blobs', id),
  trash: id => videos.update(id, { deleted_at: now() }),
  restore: id => videos.update(id, { deleted_at: null }),
  async purge(id) {
    try { localStorage.removeItem('pos:' + id); localStorage.removeItem('note-draft:video:' + id); } catch (e) {}
    const anns = await getAll('annotations', 'video_id', id);
    const mks = await getAll('markers', 'video_id', id);
    const vos = await getAll('voiceovers', 'video_id', id);
    const nts = await getAll('notes', 'video_id', id);
    await tx(['videos', 'blobs', 'annotations', 'markers', 'calibrations', 'voiceovers', 'notes', 'poses', 'stones'], 'readwrite', t => {
      nts.forEach(n => t.objectStore('notes').delete(n.id));
      t.objectStore('poses').delete(id);
      t.objectStore('stones').delete(id);
      t.objectStore('videos').delete(id);
      t.objectStore('blobs').delete(id);
      t.objectStore('calibrations').delete(id);
      anns.forEach(a => t.objectStore('annotations').delete(a.id));
      mks.forEach(m => t.objectStore('markers').delete(m.id));
      vos.forEach(v => { t.objectStore('voiceovers').delete(v.id); t.objectStore('blobs').delete('audio:' + v.id); });
    });
  },
  async emptyTrash() {
    const t = await videos.list({ trashed: true });
    for (const v of t) await videos.purge(v.id);
    return t.length;
  }
};

// ---------- Dibujos ----------
export const annotations = {
  async byVideo(videoId) {
    return (await getAll('annotations', 'video_id', videoId)).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.seq - b.seq);
  },
  add(videoId, a) {
    const rec = { ...a, id: uid(), video_id: videoId, created_at: now(), seq: performance.now() };
    return put('annotations', rec);
  },
  remove: id => del('annotations', id),
  async clear(videoId) {
    const all = await getAll('annotations', 'video_id', videoId);
    await tx(['annotations'], 'readwrite', t => all.forEach(a => t.objectStore('annotations').delete(a.id)));
  }
};

// ---------- Marcas de fase (hack, liberación, línea hog) ----------
export const markers = {
  byVideo: videoId => getAll('markers', 'video_id', videoId),
  async set(videoId, phase, t_ms) {
    const prev = (await getAll('markers', 'video_id', videoId)).find(m => m.phase === phase);
    return put('markers', { id: prev ? prev.id : uid(), video_id: videoId, phase, t_ms: Math.round(t_ms) });
  },
  remove: id => del('markers', id)
};

// ---------- Calibración de la regla ----------
export const calibrations = {
  get: videoId => get('calibrations', videoId),
  set: (videoId, c) => put('calibrations', { ...c, video_id: videoId }),
  remove: videoId => del('calibrations', videoId)
};

// ---------- Comentarios de voz ----------
export const voiceovers = {
  async byVideo(videoId) { return (await getAll('voiceovers', 'video_id', videoId)).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
  get: id => get('voiceovers', id),
  async create(meta, audioBlob) {
    const rec = { id: uid(), created_at: now(), ...meta };
    await tx(['voiceovers', 'blobs'], 'readwrite', t => {
      t.objectStore('voiceovers').put(rec);
      t.objectStore('blobs').put(audioBlob, 'audio:' + rec.id);
    });
    return rec;
  },
  audio: id => get('blobs', 'audio:' + id),
  async remove(id) {
    await tx(['voiceovers', 'blobs'], 'readwrite', t => { t.objectStore('voiceovers').delete(id); t.objectStore('blobs').delete('audio:' + id); });
  }
};

// ---------- Análisis con IA ----------
// { video_id, mode: 'lado'|'frente', model, w, h, rate, times[], lm[] (puntos empaquetados o null), overrides {fotograma: {punto: [x,y]}} }
export const poses = {
  get: videoId => get('poses', videoId),
  set: rec => put('poses', { ...rec, updated_at: now(), created_at: rec.created_at || now() }),
  // corrige un punto en un fotograma (lectura y escritura en la misma transacción)
  setOverride(videoId, frameIdx, pointIdx, xy) {
    return tx(['poses'], 'readwrite', t => new Promise((resolve, reject) => {
      const st = t.objectStore('poses'), r = st.get(videoId);
      r.onsuccess = () => {
        if (!r.result) return reject(new Error('No hay análisis'));
        const rec = r.result; rec.overrides ||= {};
        const fr = rec.overrides[frameIdx] ||= {};
        if (xy) fr[pointIdx] = xy; else { delete fr[pointIdx]; if (!Object.keys(fr).length) delete rec.overrides[frameIdx]; }
        rec.updated_at = now(); st.put(rec); resolve(rec);
      };
    }));
  },
  remove: videoId => del('poses', videoId)
};

// ---------- Seguimiento de la piedra ----------
// { video_id, rate, w, h, times[], pts[] ([x, y, r, puntuación] normalizados o null), seed {t, x, y, r, i} }
export const stones = {
  get: videoId => get('stones', videoId),
  set: rec => put('stones', { ...rec, updated_at: now(), created_at: rec.created_at || now() }),
  remove: videoId => del('stones', videoId)
};

// ---------- Partidos ----------
// match: { id, title, place, calle, date, video_id, fixed (cámara fija), calib {pts, aspect}, cuts [s] }
// shot:  { id, match_id, t0, rate, w, h, times[], pts[], lines[], sweep {izq[], der[]}, end, seed, labels {...} }
export const matches = {
  async list() { return (await getAll('matches')).sort((a, b) => (b.date || b.created_at).localeCompare(a.date || a.created_at)); },
  get: id => get('matches', id),
  async save(m) {
    const prev = m.id ? await get('matches', m.id) : null;
    const rec = { created_at: now(), ...prev, ...m, id: m.id || uid(), updated_at: now() };
    await put('matches', rec); return rec;
  },
  async remove(id) {
    const m = await get('matches', id); if (!m) return;
    const shots = await getAll('shots', 'match_id', id);
    await tx(['matches', 'shots', 'videos', 'blobs'], 'readwrite', t => {
      t.objectStore('matches').delete(id);
      shots.forEach(s => t.objectStore('shots').delete(s.id));
      for (const v of new Set([m.video_id, ...(m.video_ids || [])].filter(Boolean))) { t.objectStore('videos').delete(v); t.objectStore('blobs').delete(v); }
    });
  }
};
export const shots = {
  async byMatch(matchId) { return (await getAll('shots', 'match_id', matchId)).sort((a, b) => a.t0 - b.t0); },
  get: id => get('shots', id),
  async save(s) { const rec = { created_at: now(), ...s, id: s.id || uid(), updated_at: now() }; await put('shots', rec); return rec; },
  remove: id => del('shots', id)
};

// ---------- Notas ----------
// Una nota general por vídeo (kind 'video') y por deportista (kind 'athlete'), y notas en un fotograma (kind 'frame').
export const notes = {
  async byVideo(videoId) { return (await getAll('notes', 'video_id', videoId)).sort((a, b) => (a.t_ms ?? -1) - (b.t_ms ?? -1)); },
  async general(kind, refId) {
    const list = (await getAll('notes', kind === 'athlete' ? 'athlete_id' : 'video_id', refId)).filter(n => n.kind === kind);
    // si hubiera duplicados de versiones anteriores, gana la más reciente
    return list.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))[0] || null;
  },
  // La nota general tiene un id fijo (kind:refId): dos guardados a la vez sobrescriben la misma, nunca duplican.
  setGeneral(kind, refId, text) {
    const id = `${kind}:${refId}`;
    return tx(['notes'], 'readwrite', t => new Promise(resolve => {
      const st = t.objectStore('notes');
      const ix = st.index(kind === 'athlete' ? 'athlete_id' : 'video_id').getAll(refId);
      ix.onsuccess = () => {
        const old = ix.result.filter(n => n.kind === kind);
        old.filter(n => n.id !== id).forEach(n => st.delete(n.id));       // limpia duplicados antiguos
        const prev = old.find(n => n.id === id) || old[0];
        const rec = { id, kind, text, created_at: prev?.created_at || now(), updated_at: now(),
          ...(kind === 'athlete' ? { athlete_id: refId } : { video_id: refId }) };
        st.put(rec); resolve(rec);
      };
    }));
  },
  addAtFrame(videoId, { t_ms, frame, text }) {
    return put('notes', { id: uid(), kind: 'frame', video_id: videoId, t_ms: Math.round(t_ms), frame, text, created_at: now(), updated_at: now() });
  },
  update: async (id, text) => { const n = await get('notes', id); return put('notes', { ...n, text, updated_at: now() }); },
  restore: n => put('notes', n),
  remove: id => del('notes', id)
};

// ---------- Ajustes y estado (posición del vídeo, última copia…) ----------
export const meta = {
  async get(key, def = null) { const r = await get('meta', key); return r ? r.value : def; },
  set: (key, value) => put('meta', { key, value })
};

// ---------- Espacio y copia de seguridad ----------
export async function storageInfo() {
  let persisted = false, usage = 0, quota = 0;
  try { if (navigator.storage?.persist) persisted = await navigator.storage.persist(); } catch (e) {}
  try { const e = await navigator.storage.estimate(); usage = e.usage || 0; quota = e.quota || 0; } catch (e) {}
  return { persisted, usage, quota };
}

// Copia de los datos (deportistas, fichas de vídeo, dibujos, marcas, calibraciones). Sin los archivos de vídeo.
export async function exportData() {
  const [a, v, an, mk, ca, nt, vo, ps, sn, mt, sh] = await Promise.all([
    getAll('athletes'), getAll('videos'), getAll('annotations'), getAll('markers'), getAll('calibrations'), getAll('notes'), getAll('voiceovers'), getAll('poses'), getAll('stones'), getAll('matches'), getAll('shots')
  ]);
  return { app: 'biomecanica-curling', version: 2, exported_at: now(), athletes: a, videos: v.map(x => ({ ...x, thumb: undefined })),
    annotations: an, markers: mk, calibrations: ca, notes: nt, voiceovers: vo, poses: ps, stones: sn, matches: mt, shots: sh };
}
export async function importData(data) {
  if (!data || data.app !== 'biomecanica-curling') throw new Error('Este archivo no es una copia de esta app.');
  const files = data.__files || {};   // blobs de una copia completa: { 'video:<id>', 'audio:<id>', 'thumb:<id>' }
  const valid = (x, ...keys) => x && typeof x === 'object' && keys.every(k => typeof x[k] === 'string' && x[k]);
  const stats = { athletes: 0, videos: 0, files: 0 };
  await tx(['athletes', 'videos', 'annotations', 'markers', 'calibrations', 'notes', 'voiceovers', 'blobs', 'poses', 'stones', 'matches', 'shots'], 'readwrite', t => {
    (data.matches || []).filter(x => valid(x, 'id')).forEach(x => t.objectStore('matches').put(x));
    (data.shots || []).filter(x => valid(x, 'id', 'match_id') && Array.isArray(x.times) && Array.isArray(x.pts)).forEach(x => t.objectStore('shots').put(x));
    (data.stones || []).filter(x => valid(x, 'video_id') && Array.isArray(x.times) && Array.isArray(x.pts) && x.times.length === x.pts.length).forEach(x => t.objectStore('stones').put(x));
    (data.poses || []).filter(x => valid(x, 'video_id', 'mode') && Array.isArray(x.times) && Array.isArray(x.lm) && x.times.length === x.lm.length).forEach(x => t.objectStore('poses').put(x));
    (data.athletes || []).filter(x => valid(x, 'id', 'name')).forEach(x => { t.objectStore('athletes').put(x); stats.athletes++; });
    (data.videos || []).filter(x => valid(x, 'id')).forEach(x => {
      const rec = { ...x };
      if (files['thumb:' + x.id]) rec.thumb = files['thumb:' + x.id];
      t.objectStore('videos').put(rec); stats.videos++;
      if (files['video:' + x.id]) { t.objectStore('blobs').put(files['video:' + x.id], x.id); stats.files++; }
    });
    (data.annotations || []).filter(x => valid(x, 'id', 'video_id')).forEach(x => t.objectStore('annotations').put(x));
    (data.markers || []).filter(x => valid(x, 'id', 'video_id')).forEach(x => t.objectStore('markers').put(x));
    (data.calibrations || []).filter(x => valid(x, 'video_id')).forEach(x => t.objectStore('calibrations').put(x));
    (data.notes || []).filter(x => valid(x, 'id', 'kind')).forEach(x => t.objectStore('notes').put(x));
    (data.voiceovers || []).filter(x => valid(x, 'id', 'video_id')).forEach(x => {
      // un comentario sin su audio no sirve: solo se restaura si viene el audio
      if (files['audio:' + x.id]) { t.objectStore('voiceovers').put(x); t.objectStore('blobs').put(files['audio:' + x.id], 'audio:' + x.id); }
    });
  });
  return stats;
}
