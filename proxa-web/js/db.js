// Local-only storage (IndexedDB). Nothing here ever leaves the browser.
// Each local account has its own database: proxa-<userId>.
let _db, dbName = 'proxa';
export function useUser(id) { closeDb(); dbName = 'proxa-' + id; }
function closeDb() { if (_db) _db.then(d => d.close()).catch(() => {}); _db = null; }
export const deleteUserDb = id => new Promise(res => { if (dbName === 'proxa-' + id) closeDb(); const r = indexedDB.deleteDatabase('proxa-' + id); r.onsuccess = r.onerror = r.onblocked = () => res(); });
const open = () => (_db ??= new Promise((res, rej) => {
  const r = indexedDB.open(dbName, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('jobs', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));
const tx = async (store, mode, fn) => {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const o = fn(t.objectStore(store));
    t.oncomplete = () => res(o?.result);
    t.onerror = () => rej(t.error);
  });
};
export const kvGet = async (k, def) => (await tx('kv', 'readonly', s => s.get(k))) ?? def;
export const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
export const jobsAll = async () => ((await tx('jobs', 'readonly', s => s.getAll())) || []).sort((a, b) => b.added - a.added);
export const jobGet = id => tx('jobs', 'readonly', s => s.get(id));
export const jobPut = j => tx('jobs', 'readwrite', s => s.put(j));
export const jobDel = id => tx('jobs', 'readwrite', s => s.delete(id));

export const DEFAULT_PROFILE = {
  name: '', email: '', phone: '', location: '', links: '', summary: '',
  experience: '', education: '', projects: '', answers: '',
  bannedWords: 'spearheaded, leveraged, utilized, synergized, robust, seamless',
  rules: 'No em dashes or en dashes.\nEvery bullet must be truthful and defensible in an interview.\nNever invent employers, dates, degrees or metrics.\nNever answer Yes to a visa sponsorship question.',
};
export const DEFAULT_SETTINGS = { apiKey: '', model: 'claude-sonnet-4-5', routines: [] };
export const getProfile = async () => ({ ...DEFAULT_PROFILE, ...(await kvGet('profile', {})) });
export const getSettings = async () => ({ ...DEFAULT_SETTINGS, ...(await kvGet('settings', {})) });

export async function exportAll() {
  return { version: 1, exported: new Date().toISOString(), profile: await getProfile(), settings: { ...(await getSettings()), apiKey: '' }, jobs: await jobsAll() };
}
export async function importAll(data) {
  if (!data || data.version !== 1) throw new Error('Not a Proxa export file');
  await kvSet('profile', data.profile || {});
  await kvSet('settings', { ...(await getSettings()), ...(data.settings || {}), apiKey: (await getSettings()).apiKey });
  for (const j of data.jobs || []) await jobPut(j);
}
export async function wipeAll() {
  const d = await open(); _db = null; d.close();
  await new Promise(res => { const r = indexedDB.deleteDatabase(dbName); r.onsuccess = r.onerror = r.onblocked = () => res(); });
}
