// Copias de seguridad: completa (.zip con vídeos y audios) o solo datos (.json).
import { exportData, importData, videos, voiceovers, meta } from './db.js';
import { makeZip, readZip, ZIP_LIMIT } from './zip.js';

const ext = type => (/quicktime/.test(type) ? 'mov' : /webm/.test(type) ? 'webm' : /mp4|m4a|aac/.test(type) ? (type.startsWith('audio') ? 'm4a' : 'mp4') : 'bin');
const TYPES = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4a: 'audio/mp4', jpg: 'image/jpeg', bin: 'application/octet-stream' };

/** Copia completa. athleteId opcional: solo ese deportista (y sus vídeos). */
export async function exportFull({ athleteId = null, onProgress } = {}) {
  const data = await exportData();
  if (athleteId) {
    data.athletes = data.athletes.filter(a => a.id === athleteId);
    const vids = new Set(data.videos.filter(v => v.athlete_id === athleteId).map(v => v.id));
    data.videos = data.videos.filter(v => vids.has(v.id));
    ['annotations', 'markers', 'calibrations', 'voiceovers', 'poses', 'stones'].forEach(k => { data[k] = (data[k] || []).filter(x => vids.has(x.video_id)); });
    data.notes = data.notes.filter(n => vids.has(n.video_id) || n.athlete_id === athleteId);
    data.matches = []; data.shots = [];          // los partidos van en la copia completa
  }
  const entries = [];
  const missing = [];
  for (const v of data.videos) {
    const full = await videos.get(v.id);
    const b = await videos.blob(v.id);
    if (b) entries.push({ name: `videos/${v.id}.${ext(b.type)}`, blob: b });
    else missing.push(v.id);
    if (full?.thumb) entries.push({ name: `thumbs/${v.id}.jpg`, blob: full.thumb });
  }
  for (const vo of data.voiceovers) {
    const a = await voiceovers.audio(vo.id);
    if (a) entries.push({ name: `audio/${vo.id}.${ext(a.type || 'audio/mp4')}`, blob: a });
  }
  data.backup = { kind: athleteId ? 'athlete' : 'full', files: entries.length, missing_videos: missing.length };
  entries.unshift({ name: 'data.json', blob: new Blob([JSON.stringify(data)], { type: 'application/json' }) });
  const total = entries.reduce((s, e) => s + e.blob.size, 0);
  if (total > ZIP_LIMIT) {
    const err = new Error('La copia ocupa más de 4 GB. Haz una copia por deportista (menú ⋮ de cada deportista).');
    err.code = 'TOO_BIG'; throw err;
  }
  const zip = await makeZip(entries, onProgress);
  if (!athleteId) await meta.set('last_backup', new Date().toISOString());
  return { blob: zip, videos: data.videos.length - missing.length, size: zip.size };
}

export async function exportDataOnly() {
  const data = await exportData();
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

/** Restaura una copia .zip (completa) o .json (solo datos). No borra lo que ya hay. */
export async function restore(file) {
  if (/\.json$/i.test(file.name) || file.type === 'application/json') {
    return { ...(await importData(JSON.parse(await file.text()))), full: false };
  }
  const files = await readZip(file);
  if (!files['data.json']) throw new Error('Este .zip no es una copia de esta app.');
  const data = JSON.parse(await files['data.json'].text());
  const map = {};
  for (const [name, blob] of Object.entries(files)) {
    const m = name.match(/^(videos|audio|thumbs)\/([\w-]+)\.(\w+)$/);
    if (!m) continue;
    const kind = { videos: 'video', audio: 'audio', thumbs: 'thumb' }[m[1]];
    map[`${kind}:${m[2]}`] = new Blob([blob], { type: TYPES[m[3]] || '' });
  }
  data.__files = map;
  return { ...(await importData(data)), full: true };
}

export async function backupStatus() {
  const last = await meta.get('last_backup');
  const n = (await videos.list()).length + (await videos.list({ trashed: true })).length;
  const days = last ? Math.floor((Date.now() - new Date(last)) / 864e5) : null;
  return { last, days, videos: n, due: n > 0 && (days === null || days >= 14) };
}
