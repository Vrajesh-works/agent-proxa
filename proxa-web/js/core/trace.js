// C1 truthfulness check (docs/CONTRACT.md). Pure code, no model: every tailored bullet must trace to a master bullet,
// and no number, technical term or skill may appear that the master does not contain.
// ponytail: lexical check only. A reworded claim that changes meaning ("helped" -> "led") passes; humans catch that at the gate.

const NUM = /\d+(?:\.\d+)?/g;
const DASH = /[\u2014\u2013]/;
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const tokens = s => String(s || '').split(/[\s,;:()\/"'!?\[\]{}]+/).map(t => t.replace(/[.,]+$/, '')).filter(Boolean);
const isNumber = t => /^\d+(\.\d+)?%?\+?$/.test(t);
const isTerm = t => !isNumber(t) && (/[A-Z]/.test(t.slice(1)) || /\d/.test(t) || /[+#]/.test(t) || /\w\.\w/.test(t));

export function masterText(m) {
  const parts = [m.name, m.summary, m.location, m.links, ...(m.skills || [])];
  for (const e of m.experience || []) parts.push(e.company, e.title, e.dates, e.location, ...(e.bullets || []).map(b => b.text));
  for (const p of m.projects || []) parts.push(p.name, p.stack, ...(p.bullets || []).map(b => b.text));
  for (const e of m.education || []) parts.push(e.school, e.degree, e.dates);
  return parts.filter(Boolean).join('\n');
}

export function checkTailored(t, master, { bannedWords = '' } = {}) {
  const problems = [];
  const add = (rule, where, detail) => problems.push({ rule, where, detail });
  const okShape = t && typeof t === 'object' && ['experience', 'projects', 'skills'].every(k => t[k] == null || Array.isArray(t[k]))
    && (t.summary == null || typeof t.summary === 'string');
  if (!okShape) return { ok: false, problems: [{ rule: 'malformed', where: 'output', detail: 'not a tailored resume object' }] };

  const all = masterText(master);
  const allNums = new Set(all.match(NUM) || []);
  const allTokens = new Set(tokens(all).map(x => x.toLowerCase()));
  const banned = String(bannedWords).split(',').map(w => w.trim()).filter(Boolean).map(w => new RegExp(`\\b${reEsc(w)}`, 'i'));

  const text = (s, where, nums) => {
    if (typeof s !== 'string') return add('malformed', where, 'text is not a string');
    const newNums = (s.match(NUM) || []).filter(n => !nums.has(n));
    if (newNums.length) add('new-number', where, newNums.join(', '));
    const newTerms = tokens(s).filter(x => isTerm(x) && !allTokens.has(x.toLowerCase()));
    if (newTerms.length) add('new-term', where, newTerms.join(', '));
    if (DASH.test(s)) add('dash', where, '');
    const hit = banned.filter(re => re.test(s));
    if (hit.length) add('banned-word', where, hit.map(re => re.source.slice(2)).join(', '));
  };

  if (t.summary) text(t.summary, 'summary', allNums);
  for (const [kind, list] of [['experience', master.experience || []], ['projects', master.projects || []]]) {
    for (const entry of t[kind] || []) {
      const src = list.find(e => e.id === entry?.id);
      if (!src) { add('unknown-entry', `${kind}:${entry?.id}`, ''); continue; }
      if (!Array.isArray(entry.bullets)) { add('malformed', `${kind}:${entry.id}`, 'bullets is not a list'); continue; }
      for (const b of entry.bullets) {
        const where = `${kind}:${entry.id}:${b?.src}`;
        const mb = (src.bullets || []).find(x => x.id === b?.src);
        if (!mb) { add('unknown-source', where, ''); continue; }
        text(b.text, where, new Set(mb.text.match(NUM) || []));
      }
    }
  }
  const skills = new Set((master.skills || []).map(s => s.toLowerCase()));
  const extra = (t.skills || []).filter(s => typeof s !== 'string' || !skills.has(s.toLowerCase()));
  if (extra.length) add('new-skill', 'skills', extra.join(', '));
  return { ok: !problems.length, problems };
}
