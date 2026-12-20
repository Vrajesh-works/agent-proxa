// C2 human gate (docs/CONTRACT.md). An approval is bound to the exact HTML the user saw, the master it came from
// and the job description, by SHA-256. Any change, or 24 hours passing, and the approval stops counting.
export const DECISIONS = ['approve', 'refuse', 'defer'];
export const MAX_AGE_MS = 24 * 3600e3;

// Key-sorted JSON, so the same master always hashes the same regardless of key order.
export const canonical = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);

export async function sha256(s) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const jdOf = job => job.description || job.jd || '';
const hashes = async ({ job, master, html }) => ({ resumeHash: await sha256(html), masterHash: await sha256(canonical(master)), jdHash: await sha256(jdOf(job)) });

export async function makeProposal({ job, master, html, now = Date.now() }) {
  return { jobId: job.id, ...(await hashes({ job, master, html })), createdAt: now };
}

export function decide(proposal, decision, at = Date.now()) {
  if (!DECISIONS.includes(decision)) throw new Error(`Unknown decision "${decision}". Use approve, refuse or defer.`);
  return { proposal, decision, at };
}

export async function check(d, current, now = Date.now()) {
  if (d?.decision !== 'approve') return { valid: false, reason: 'not-approved' };
  if (!(now - d.at < MAX_AGE_MS)) return { valid: false, reason: 'expired' };
  const h = await hashes(current), p = d.proposal;
  if (h.resumeHash !== p.resumeHash) return { valid: false, reason: 'resume-changed' };
  if (h.masterHash !== p.masterHash) return { valid: false, reason: 'master-changed' };
  if (h.jdHash !== p.jdHash) return { valid: false, reason: 'jd-changed' };
  return { valid: true, reason: '' };
}
