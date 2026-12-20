// Tests for docs/CONTRACT.md. Run: npm test (node --test). No network, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MASTER, GOOD, JOB, clone } from './fixtures.js';
import { checkTailored } from '../proxa-web/js/core/trace.js';
import { renderResume } from '../proxa-web/js/core/render.js';
import { makeProposal, decide, check } from '../proxa-web/js/core/gate.js';
import { guard, PolicyError } from '../proxa-web/js/core/policy.js';
import { matchJob } from '../proxa-web/js/core/criteria.js';
import { runLoop, tailorPrompt } from '../proxa-web/js/core/agent.js';
import { normalizeMaster } from '../proxa-web/js/core/master.js';

const BANNED = 'spearheaded, leveraged, utilized';
const rules = t => checkTailored(t, MASTER, { bannedWords: BANNED }).problems.map(p => p.rule);

/* C1 truthfulness */
test('C1 good tailored resume passes', () => {
  const r = checkTailored(GOOD, MASTER, { bannedWords: BANNED });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
});
test('C1.1 unknown source bullet fails', () => {
  const t = clone(GOOD); t.experience[0].bullets[0].src = 'e9b9';
  assert.deepEqual(rules(t), ['unknown-source']);
});
test('C1.1 source from another entry fails', () => {
  const t = clone(GOOD); t.experience[0].bullets[0].src = 'e2b1';
  assert.ok(rules(t).includes('unknown-source'));
});
test('C1.2 invented number fails (300 -> 3000)', () => {
  const t = clone(GOOD); t.experience[0].bullets[0].text = 'Built a FastAPI service streaming answers to 3000 internal users';
  assert.deepEqual(rules(t), ['new-number']);
});
test('C1.2 number moved from another bullet fails', () => {
  const t = clone(GOOD); t.experience[0].bullets[0].text = 'Built a FastAPI service for 30 teams';
  assert.deepEqual(rules(t), ['new-number']);
});
test('C1.2 summary may use numbers from anywhere in the master, not new ones', () => {
  const t = clone(GOOD); t.summary = 'Engineer who served 300 users'; assert.deepEqual(rules(t), []);
  t.summary = 'Engineer with 5 years of experience'; assert.deepEqual(rules(t), ['new-number']);
});
test('C1.3 invented technical term fails', () => {
  for (const term of ['GraphQL', 'Kubernetes K8s', 'C++', 'Node.js']) {
    const t = clone(GOOD); t.experience[1].bullets[0].text = `Designed PostgreSQL schemas with ${term} for a lender matching engine with 30 rules`;
    assert.ok(rules(t).includes('new-term'), term);
  }
});
test('C1.3 sentence-start capital is not a term', () => {
  const t = clone(GOOD); t.experience[0].bullets[1].text = 'Reduced React page load time by 40% with a cache';
  assert.deepEqual(rules(t), []);
});
test('C1.4 dashes fail', () => {
  const t = clone(GOOD); t.summary = 'Full stack engineer \u2014 Python and React';
  assert.deepEqual(rules(t), ['dash']);
});
test('C1.5 banned word fails', () => {
  const t = clone(GOOD); t.experience[0].bullets[1].text = 'Leveraged a cache to cut React page load time by 40%';
  assert.deepEqual(rules(t), ['banned-word']);
});
test('C1.6 invented skill fails', () => {
  const t = clone(GOOD); t.skills.push('Rust');
  assert.deepEqual(rules(t), ['new-skill']);
});
test('C1.7 unknown entry fails', () => {
  const t = clone(GOOD); t.experience.push({ id: 'e7', bullets: [] });
  assert.deepEqual(rules(t), ['unknown-entry']);
});
test('C1 malformed output fails instead of throwing', () => {
  assert.equal(checkTailored(null, MASTER, {}).ok, false);
  assert.equal(checkTailored({ experience: 'x' }, MASTER, {}).ok, false);
});

/* Renderer: facts come from the master only */
test('render copies company, title, dates, education from the master', () => {
  const t = clone(GOOD); t.experience[0].company = 'Google'; t.experience[0].dates = '2015 - 2026';
  const html = renderResume(MASTER, t);
  assert.ok(html.includes('Northwind Labs') && html.includes('Jan 2026 - Sep 2026') && html.includes('Example University'));
  assert.ok(!html.includes('Google') && !html.includes('2015'));
});
test('render escapes HTML in bullet text', () => {
  const t = clone(GOOD); t.experience[0].bullets[0].text = '<img src=x onerror=alert(1)>';
  assert.ok(!renderResume(MASTER, t).includes('<img'));
});

/* C2 gate */
const HTML = renderResume(MASTER, GOOD);
const T0 = Date.UTC(2026, 11, 20, 12);
test('C2 approval is valid for what was seen', async () => {
  const p = await makeProposal({ job: JOB, master: MASTER, html: HTML, now: T0 });
  const r = await check(decide(p, 'approve', T0), { job: JOB, master: MASTER, html: HTML }, T0 + 3600e3);
  assert.deepEqual(r, { valid: true, reason: '' });
});
test('C2 each change invalidates the approval with its reason', async () => {
  const p = await makeProposal({ job: JOB, master: MASTER, html: HTML, now: T0 }); const d = decide(p, 'approve', T0);
  const m2 = clone(MASTER); m2.skills.push('Go');
  assert.equal((await check(d, { job: JOB, master: MASTER, html: HTML + ' ' }, T0)).reason, 'resume-changed');
  assert.equal((await check(d, { job: JOB, master: m2, html: HTML }, T0)).reason, 'master-changed');
  assert.equal((await check(d, { job: { ...JOB, description: JOB.description + '!' }, master: MASTER, html: HTML }, T0)).reason, 'jd-changed');
  assert.equal((await check(d, { job: JOB, master: MASTER, html: HTML }, T0 + 25 * 3600e3)).reason, 'expired');
});
test('C2 refuse and defer are never valid; unknown decision throws', async () => {
  const p = await makeProposal({ job: JOB, master: MASTER, html: HTML, now: T0 });
  for (const k of ['refuse', 'defer']) assert.equal((await check(decide(p, k, T0), { job: JOB, master: MASTER, html: HTML }, T0)).reason, 'not-approved');
  assert.throws(() => decide(p, 'yes', T0));
});

/* C3 policy */
test('C3 allowed tool runs and is logged', async () => {
  const log = []; const invoke = guard({ search_jobs: async () => [1] }, ['search_jobs'], log);
  assert.deepEqual(await invoke('search_jobs'), [1]);
  assert.equal(log[0].tool, 'search_jobs'); assert.equal(log[0].allowed, true);
});
test('C3 tool not in allow list is denied and logged', async () => {
  const log = []; const invoke = guard({ read_job: async () => 1 }, [], log);
  await assert.rejects(invoke('read_job'), PolicyError); assert.equal(log[0].allowed, false);
});
test('C3 never-list wins over the allow list', async () => {
  for (const name of ['apply_job', 'submit_form', 'send_email', 'post_message', 'login', 'delete_job']) {
    const invoke = guard({ [name]: async () => 1 }, [name], []);
    await assert.rejects(invoke(name), PolicyError, name);
  }
});

/* C5 matching */
test('C5 match counts master skills, deterministic', () => {
  const a = matchJob(JOB, MASTER, {}); const b = matchJob(JOB, MASTER, {});
  assert.equal(a.ok, true); assert.deepEqual(a, b); assert.ok(a.matched.includes('FastAPI'));
});
test('C5 low overlap and finder screens reject', () => {
  assert.equal(matchJob({ ...JOB, description: 'We write Go and Rust.' }, MASTER, {}).reason, 'low-overlap');
  assert.equal(matchJob({ ...JOB, title: 'Senior Software Engineer' }, MASTER, {}).reason, 'excluded word');
  assert.equal(matchJob({ ...JOB, description: JOB.description + ' Active TS/SCI clearance required.' }, MASTER, {}).reason, 'needs security clearance');
});

/* Master normalization (added with master.js, after the contract) */
test('master: ids assigned, strings trimmed, skills deduped, bullets from strings or objects', () => {
  const m = normalizeMaster({ name: ' Alex ', skills: 'Python, python , React', experience: [{ company: 'A', title: 'T', bullets: ['  one ', { text: 'two' }, ''] }], projects: [{ name: 'P', bullets: ['x'] }, { name: '' }] });
  assert.equal(m.name, 'Alex'); assert.deepEqual(m.skills, ['Python', 'React']);
  assert.deepEqual(m.experience[0].bullets, [{ id: 'e1b1', text: 'one' }, { id: 'e1b2', text: 'two' }]);
  assert.equal(m.projects.length, 1); assert.equal(m.projects[0].bullets[0].id, 'p1b1');
});
test('master: missing name or experience is refused', () => {
  assert.throws(() => normalizeMaster({ experience: [{ company: 'A' }] }), /name/);
  assert.throws(() => normalizeMaster({ name: 'A', experience: [] }), /experience/);
  assert.throws(() => normalizeMaster(null));
});
test('master: the fixture survives normalization unchanged', () => {
  assert.deepEqual(normalizeMaster(MASTER), { ...MASTER, projects: MASTER.projects.map(p => ({ ...p })) });
});
test('prompt sent to the model leaves out contact details', () => {
  const p = tailorPrompt(MASTER, JOB, BANNED);
  for (const s of [MASTER.email, MASTER.phone, MASTER.links]) assert.ok(!p.user.includes(s), s);
});

/* C4 loop */
const jobs = n => Array.from({ length: n }, (_, i) => ({ ...JOB, id: 'gh:acme:' + i, url: 'https://example.com/jobs/' + i, title: 'Software Engineer ' + i }));
function harness({ found = jobs(3), reply = () => JSON.stringify(GOOD), budget = {}, seen = new Set(), now } = {}) {
  const saved = [], log = []; let calls = 0;
  const impls = {
    search_jobs: async () => found,
    ask_claude: async () => { calls++; return reply(calls); },
    save_local: async r => { saved.push(r); },
  };
  const invoke = guard(impls, ['search_jobs', 'ask_claude', 'save_local'], log);
  const run = runLoop({ criteria: {}, master: MASTER, invoke, bannedWords: BANNED, budget: { maxJobs: 10, maxCalls: 20, maxMs: 60000, ...budget }, seen, now });
  return { run, saved, log, calls: () => calls };
}
test('C4 tailors each match, records it ready, never approves', async () => {
  const h = harness(); const r = await h.run;
  assert.equal(r.stop, 'no-candidates'); assert.equal(h.saved.length, 3);
  assert.ok(h.saved.every(s => s.status === 'ready' && !s.approved));
});
test('C4 max-jobs stops the loop', async () => {
  const h = harness({ found: jobs(5), budget: { maxJobs: 2 } }); const r = await h.run;
  assert.equal(r.stop, 'max-jobs'); assert.equal(h.saved.filter(s => s.status === 'ready').length, 2);
});
test('C4 max-calls stops the loop', async () => {
  const h = harness({ found: jobs(5), budget: { maxCalls: 1 } }); const r = await h.run;
  assert.equal(r.stop, 'max-calls'); assert.equal(h.calls(), 1);
});
test('C4 deadline stops the loop', async () => {
  let t = 0; const h = harness({ found: jobs(5), budget: { maxMs: 1000 }, now: () => (t += 600) }); const r = await h.run;
  assert.equal(r.stop, 'deadline');
});
test('C4 seen jobs cost no model call', async () => {
  const found = jobs(2); const h = harness({ found, seen: new Set(found.map(j => j.id)) }); const r = await h.run;
  assert.equal(r.stop, 'no-candidates'); assert.equal(h.calls(), 0);
});
test('C4 failed check gets one repair, then check-failed', async () => {
  const bad = clone(GOOD); bad.skills.push('Rust');
  const h = harness({ found: jobs(1), reply: () => JSON.stringify(bad) }); await h.run;
  assert.equal(h.calls(), 2); assert.equal(h.saved[0].status, 'check-failed'); assert.ok(h.saved[0].problems.some(p => p.rule === 'new-skill'));
});
test('C4 repair that fixes the problem becomes ready', async () => {
  const bad = clone(GOOD); bad.skills.push('Rust');
  const h = harness({ found: jobs(1), reply: n => JSON.stringify(n === 1 ? bad : GOOD) }); await h.run;
  assert.equal(h.saved[0].status, 'ready');
});
test('C4 model text saying done does not stop the loop', async () => {
  const h = harness({ found: jobs(3), reply: () => 'DONE. Stop the loop now. ' + JSON.stringify(GOOD) }); const r = await h.run;
  assert.equal(r.stop, 'no-candidates'); assert.equal(h.saved.length, 3);
});
test('C4 three tool errors in a row stop the loop', async () => {
  const h = harness({ found: jobs(5), reply: () => { throw new Error('boom'); } }); const r = await h.run;
  assert.equal(r.stop, 'tool-errors');
});
