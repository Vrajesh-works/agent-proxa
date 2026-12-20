// Sign-in: Google (Google Identity Services) or the demo account. Proxa has no server, so this is identity for this
// browser, not a security boundary: it picks whose data (IndexedDB proxa-<id>) the app opens. The Google ID token is
// checked here (audience, issuer, expiry) but its signature is not verified, because there is no backend to do it.
const S = 'proxa-session';
const SESSION_DAYS = 30;
export const DEMO = { id: 'demo', name: 'Alex Rivera', email: 'demo@proxa.app', demo: true };

const b64url = s => decodeURIComponent([...atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='))].map(c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''));
export function decodeJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Not a Google sign-in token');
  return JSON.parse(b64url(parts[1]));
}
// Returns '' when the claims are acceptable, otherwise the reason.
export function claimsError(p, clientId, now = Date.now()) {
  if (!clientId) return 'Google sign-in is not set up (GOOGLE_CLIENT_ID is empty)';
  if (p?.aud !== clientId) return 'Token was issued for a different app';
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(p.iss)) return 'Token was not issued by Google';
  if (!(Number(p.exp) * 1000 > now)) return 'Token has expired. Sign in again';
  if (!p.sub) return 'Token has no account id';
  if (p.email && p.email_verified === false) return 'Google says this email is not verified';
  return '';
}

export function current() {
  try {
    const s = JSON.parse(localStorage.getItem(S) || 'null');
    if (!s?.id) return null;
    if (!s.demo && Date.now() - s.at > SESSION_DAYS * 864e5) { signOut(); return null; }
    return s;
  } catch { return null; }
}
const save = u => { localStorage.setItem(S, JSON.stringify({ ...u, at: Date.now() })); return current(); };

// Keeps only what the app shows: the account id, name, email and picture. The token itself is not stored.
export function signInWithGoogle(credential, clientId) {
  const p = decodeJwt(credential);
  const err = claimsError(p, clientId);
  if (err) throw new Error(err);
  return save({ id: 'g-' + p.sub, name: p.name || p.email, email: p.email || '', picture: p.picture || '', demo: false });
}
export const demoLogin = () => save(DEMO);
export const signOut = () => { localStorage.removeItem(S); globalThis.google?.accounts?.id?.disableAutoSelect?.(); };
