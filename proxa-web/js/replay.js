// Replay model: a seeded stand-in for Claude, so the loop and the human gate can run without a Claude plan.
// It answers the same prompts through the same ask_claude tool. The app labels it on every screen, and it is never
// evidence about model quality. Tailoring copies the master bullets that share the most words with the job, verbatim.
// With { fabricate: true } its first answer adds one tool from the job that the master lacks, so C1 and the repair can
// be seen working; the repair answer is clean.
import { DEMO_MASTER, DEMO_RESUME_TEXT } from './demo.js';

const between = (s, a, b) => { const i = s.indexOf(a); if (i < 0) return ''; const j = s.indexOf(b, i + a.length); return s.slice(i + a.length, j < 0 ? undefined : j); };
const words = s => new Set(String(s).toLowerCase().match(/[a-z][a-z0-9+#.]*/g) || []);
const BAIT = ['Kubernetes', 'Kafka', 'Terraform', 'GraphQL', 'Snowflake', 'Spark', 'Rust'];

export function replay(req, { fabricate = false } = {}) {
  const u = String(req?.user || '');
  if (u.startsWith('RESUME TEXT')) {
    const flat = s => s.replace(/\s+/g, ' ').trim();   // a PDF or DOCX of the sample differs only in spacing
    if (flat(between(u, '<resume>\n', '\n</resume>')) === flat(DEMO_RESUME_TEXT)) return JSON.stringify(DEMO_MASTER);
    throw new Error('The Replay model only knows the sample resume. Connect Claude to read your own.');
  }
  const master = JSON.parse(between(u, 'MASTER RESUME\n', '\n\nJOB\n'));
  const jd = between(u, '<job>', '</job>'), jw = words(jd);
  const score = t => [...words(t)].filter(w => jw.has(w)).length;
  const pick = bs => [...bs].sort((a, b) => score(b.text) - score(a.text)).slice(0, 4).map(b => ({ src: b.id, text: b.text }));
  const out = {
    summary: master.summary || '',
    experience: master.experience.map(e => ({ id: e.id, bullets: pick(e.bullets) })),
    projects: (master.projects || []).slice(0, 2).map(p => ({ id: p.id, bullets: pick(p.bullets) })),
    skills: [...master.skills].sort((a, b) => score(b) - score(a)),
  };
  if (fabricate && !u.includes('<previous_output>')) {
    const known = JSON.stringify(master).toLowerCase();
    const bait = BAIT.find(t => jd.includes(t) && !known.includes(t.toLowerCase())) || BAIT.find(t => !known.includes(t.toLowerCase()));
    const b = out.experience[0]?.bullets[0];
    if (b) b.text += ` on ${bait}`;
  }
  return JSON.stringify(out);
}
