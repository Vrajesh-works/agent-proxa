// Local accounts. Proxa has no server, so accounts live only in this browser:
// the password is hashed (PBKDF2, 150k rounds) and only gates access on a shared computer.
const K = 'proxa-users', S = 'proxa-session';
export const DEMO = { name: 'Alex Rivera', email: 'demo@proxa.app', password: 'demo1234' };

export const users = () => { try { return JSON.parse(localStorage.getItem(K) || '[]'); } catch { return []; } };
const save = u => localStorage.setItem(K, JSON.stringify(u));
const pub = u => u && ({ id: u.id, name: u.name, email: u.email, created: u.created, demo: !!u.demo });
export const publicUsers = () => users().map(pub);
export function current() {
  let s = null; try { s = JSON.parse(localStorage.getItem(S) || sessionStorage.getItem(S) || 'null'); } catch {}
  return pub(s && users().find(u => u.id === s.id));
}
function setSession(u, remember = true) {
  localStorage.removeItem(S); sessionStorage.removeItem(S);
  (remember ? localStorage : sessionStorage).setItem(S, JSON.stringify({ id: u.id, at: Date.now() }));
}
async function hash(pw, salt) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const norm = e => String(e || '').trim().toLowerCase();
export function validate({ name, email, password }, signup) {
  if (signup && !String(name || '').trim()) return 'Enter your name';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm(email))) return 'Enter a valid email';
  if (!password || (signup && password.length < 8)) return signup ? 'Use at least 8 characters for the password' : 'Enter your password';
  return '';
}
export async function signUp({ name, email, password, demo = false, remember = true }) {
  const err = validate({ name, email, password }, true); if (err) throw new Error(err);
  email = norm(email);
  if (users().some(u => u.email === email)) throw new Error('An account with this email already exists on this browser. Sign in instead.');
  const salt = crypto.randomUUID();
  const u = { id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.trim(), email, salt, hash: await hash(password, salt), created: Date.now(), demo };
  save([...users(), u]); setSession(u, remember); return pub(u);
}
export async function signIn(email, password, remember = true) {
  const err = validate({ email, password }, false); if (err) throw new Error(err);
  const u = users().find(x => x.email === norm(email));
  if (!u) throw new Error('No account with that email on this browser.');
  if (await hash(password, u.salt) !== u.hash) throw new Error('Wrong password.');
  setSession(u, remember); return pub(u);
}
export async function changePassword(id, oldPw, newPw) {
  if (!newPw || newPw.length < 8) throw new Error('Use at least 8 characters');
  const all = users(); const u = all.find(x => x.id === id); if (!u) throw new Error('Account not found');
  if (await hash(oldPw, u.salt) !== u.hash) throw new Error('Current password is wrong');
  u.salt = crypto.randomUUID(); u.hash = await hash(newPw, u.salt); save(all);
}
export function updateName(id, name) { const all = users(); const u = all.find(x => x.id === id); if (u && name.trim()) { u.name = name.trim(); save(all); } }
export const signOut = () => { localStorage.removeItem(S); sessionStorage.removeItem(S); };
export function removeAccount(id) { save(users().filter(u => u.id !== id)); if (current()?.id === id) signOut(); }
export async function demoLogin() {
  const u = users().find(x => x.email === DEMO.email);
  if (!u) return { user: await signUp({ ...DEMO, demo: true }), fresh: true };
  return { user: await signIn(DEMO.email, DEMO.password), fresh: false };
}
