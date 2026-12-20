// C5 matching (docs/CONTRACT.md). Deterministic, no model: the finder's existing screens, then skill overlap with the master.
import { makeOpts, quickReject, screen } from '../finder.js';

const wordRe = w => new RegExp('(?<![A-Za-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9])', 'i');

export function matchJob(job, master, criteria = {}) {
  const o = makeOpts(criteria);
  const r = quickReject(job, o);
  if (r) return { ok: false, reason: r, matched: [] };
  const s = screen(job, o);
  if (s.drop) return { ok: false, reason: s.drop, matched: [] };
  const text = `${job.title || ''}\n${job.description || ''}`;
  const matched = (master.skills || []).filter(k => wordRe(k).test(text));
  if (matched.length < (criteria.minSkills ?? 2)) return { ok: false, reason: 'low-overlap', matched };
  return { ok: true, reason: '', matched, flags: s.flags || [] };
}
