// Proxa web app: sign in (Google or demo) -> master resume -> criteria -> the loop finds and tailors -> you decide.
// The loop (core/agent.js) reaches tools only through guard() (core/policy.js). Every resume it writes waits here for a
// human decision bound to the exact HTML shown (core/gate.js); Download works only while that approval is valid.
import * as db from './db.js';
import { connection, ask } from './claude.js';
import { icon, hydrateIcons } from './icons.js';
import { symbol, lockup } from './brand.js';
import * as auth from './auth.js';
import { GOOGLE_CLIENT_ID } from './config.js';
import { extractText } from './upload.js';
import { DEMO_MASTER, DEMO_RESUME_TEXT } from './demo.js';
import { DEFAULTS as FIND, searchBoards, greenhouseDetail } from './finder.js';
import { runLoop, tailorOne, budgetOf, parseTailored } from './core/agent.js';
import { fit } from './core/match.js';
import { rankFeed } from './core/feed.js';
import { STAGES, stageOf, moveTo, setNotes, board, summary, toCsv, applyMarks, localDay } from './core/tracker.js';
import { guard } from './core/policy.js';
import { normalizeMaster, masterPrompt } from './core/master.js';
import { checkMasterSource } from './core/trace.js';
import { renderResume, printable } from './core/render.js';
import { makeProposal, decide, check, sha256, canonical, MAX_AGE_MS } from './core/gate.js';
import { resumePdf } from './core/pdf.js';
import { handoff, formUrl } from './core/handoff.js';
import { profileFields, DECLINE } from './core/profile.js';
import * as bridge from './bridge.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const logoSq = name => `<div class="logo-sq" aria-hidden="true">${esc(String(name || '?').trim().slice(0, 1).toUpperCase())}</div>`;
const ago = t => { const d = (Date.now() - t) / 1000; return d < 60 ? 'just now' : d < 3600 ? `${Math.floor(d / 60)}m ago` : d < 86400 ? `${Math.floor(d / 3600)}h ago` : d < 604800 ? `${Math.floor(d / 86400)}d ago` : new Date(t).toLocaleDateString(); };
const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const first = n => String(n || '').trim().split(/\s+/)[0];
// Only http(s) links ever become an href (security review S5).
const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };

function toast(msg, kind = '') {
  let box = $('.toasts'); if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); document.body.append(box); }
  // The same message again (several quick saves) restarts the one on screen instead of stacking copies.
  const last = box.lastElementChild;
  if (last?.dataset.msg === `${kind}:${msg}`) { clearTimeout(last.timer); last.timer = setTimeout(() => last.remove(), 3600); return; }
  const t = document.createElement('div'); t.className = 'toast'; t.dataset.msg = `${kind}:${msg}`; t.innerHTML = `${icon(kind === 'err' ? 'alert' : 'check')}<span>${esc(msg)}</span>`; box.append(t); t.timer = setTimeout(() => t.remove(), 3600);
}
function modal(title, body) {
  const s = document.createElement('div'); s.className = 'scrim';
  s.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-h"><h2>${esc(title)}</h2><button class="btn ghost icon" data-x aria-label="Close">${icon('x')}</button></div><div class="modal-b">${body}</div></div>`;
  const close = () => { s.remove(); document.removeEventListener('keydown', k); };
  const k = e => e.key === 'Escape' && close();
  s.addEventListener('mousedown', e => e.target === s && close()); $('[data-x]', s).onclick = close; document.addEventListener('keydown', k);
  document.body.append(s); return { el: s, close };
}
const setTheme = t => { document.documentElement.dataset.theme = t; localStorage.setItem('proxa-theme', t); };
const toggleTheme = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

/* ---------------- shared state ---------------- */
const STATUS = { ready: ['To review', 'c-ready'], 'check-failed': ['Check failed', 'c-rejected'], skipped: ['Skipped', 'c-queued'], approve: ['Approved', 'c-offer'], refuse: ['Refused', 'c-rejected'], defer: ['Deferred', 'c-approved'] };
const statusOf = j => j.decision?.decision || j.status;
const chip = j => { const [t, c] = STATUS[statusOf(j)] || [statusOf(j), '']; return `<span class="chip ${c}">${esc(t)}</span>`; };
const STOP = { 'max-jobs': 'Reached the job limit', 'max-calls': 'Reached the Claude call limit', 'max-reads': 'Reached the job-read limit', deadline: 'Ran out of time', 'no-candidates': 'No more matching jobs', 'tool-errors': 'Stopped after 3 tool errors in a row' };
const INVALID = { 'not-approved': 'it is not approved', expired: 'more than 24 hours passed since you approved it', 'resume-changed': 'the resume changed', 'master-changed': 'your master resume changed', 'jd-changed': 'the job posting changed', malformed: 'the approval record is damaged' };
const getMaster = async () => (await db.kvGet('master'))?.master || null;
const CRIT_KEYS = ['roles', 'exclude', 'skipCompanies', 'hours', 'maxYears', 'usOnly', 'skipDefense', 'boards'];
const getCriteria = async () => ({ ...Object.fromEntries(CRIT_KEYS.map(k => [k, FIND[k]])), minSkills: 2, ...(await db.kvGet('criteria', {})) });
const getBudget = async () => budgetOf(await db.kvGet('budget', {}));
// C6c: a new decision on a job, or a new master, removes handoffs the extension holds. No extension, nothing to remove.
const unstage = p => (conn.extension ? bridge.call('unstage', p, 5000).catch(() => {}) : Promise.resolve());
// C8c: the extension scores job pages against the confirmed master, so it gets a fresh copy whenever the master, the
// criteria or the banned words change, and drops it on sign out and Delete all data.
const forgetExt = () => (conn.extension ? bridge.call('forget', {}, 5000).catch(() => {}) : Promise.resolve());
async function syncExt() {
  if (!conn.extension) return;
  const m = await getMaster();
  if (!m) return forgetExt();
  await bridge.call('sync', { master: m, criteria: await getCriteria(), bannedWords: (await db.getSettings()).bannedWords }, 5000).catch(() => {});
}
// C9c: "I submitted it" marks the user made in the side panel move those approved jobs to Applied.
async function takeMarks() {
  if (!conn.extension) return 0;
  const marks = await bridge.call('applied', {}, 5000).catch(() => []);
  const changed = applyMarks(await db.jobsAll(), marks);
  for (const j of changed) await db.jobPut(j);
  if (changed.length) toast(`${changed.length === 1 ? `${changed[0].title} at ${changed[0].company} is` : `${changed.length} jobs are`} now Applied, from the extension`);
  return changed.length;
}
const signOut = async () => { await forgetExt(); auth.signOut(); toast('Signed out'); showAuth(); };

let conn = { ready: false };
async function refreshConn() {
  conn = await connection();
  const [dot, label, sub] = conn.replay ? ['warn', 'Replay model', 'Seeded, not Claude']
    : conn.ready ? ['ok', conn.provider === 'api-key' ? 'Claude API key' : 'Claude plan', conn.plan ? `${conn.plan} plan` : 'Connected']
    : conn.extension ? ['warn', 'Not signed in', 'Open the extension'] : ['bad', 'Not connected', 'Install the extension'];
  $('#conn').innerHTML = `<span class="dot ${dot}"></span><div class="grow"><b>${esc(label)}</b><span>${esc(sub)}</span></div>`;
  return conn;
}
async function counts() {
  const jobs = await db.jobsAll();
  $('#cnt-ready').textContent = jobs.filter(j => statusOf(j) === 'ready').length || '';
  return jobs;
}
const jrow = j => `<a class="jrow" href="#/job/${encodeURIComponent(j.id)}">${logoSq(j.company)}<div class="grow"><b>${esc(j.title)}</b><span class="s">${esc(j.company)}${j.location ? ' · ' + esc(j.location) : ''}${j.reason ? ' · ' + esc(j.reason) : ''}</span></div>${chip(j)}<span class="s" style="width:64px;text-align:right">${esc(ago(j.added))}</span></a>`;
const empty = (ic, title, text, cta = '') => `<div class="empty"><div class="art">${icon(ic)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>${cta}</div>`;

/* ---------------- home ---------------- */
async function home() {
  const u = auth.current(), m = await db.kvGet('master'), jobs = await counts(), runs = await db.kvGet('runs', []);
  const n = s => jobs.filter(j => statusOf(j) === s).length;
  const steps = [
    [true, 'Signed in', u.demo ? 'Demo account' : `Google account ${u.email}`, ''],
    [!!m, 'Confirm your master resume', m ? `${m.master.experience.length} roles and ${m.master.skills.length} skills, confirmed ${ago(m.confirmedAt)}` : 'Upload your resume and check what Proxa read', '#/master'],
    [conn.ready, conn.replay ? 'Replay model is on' : 'Connect Claude', conn.replay ? 'A seeded stand-in, not Claude. Switch in Settings' : conn.ready ? (conn.plan ? `${conn.plan} plan` : 'Ready') : 'Install the extension and sign in', '#/settings'],
    [runs.length > 0, 'Find and tailor', runs[0] ? `Last run ${ago(runs[0].at)}: ${STOP[runs[0].stop] || runs[0].stop}` : 'Choose the jobs you want, then run', '#/run'],
    [n('approve') > 0, 'Review every resume', n('ready') ? `${n('ready')} waiting for your decision` : 'Approve, refuse or defer each one', '#/jobs'],
  ];
  const waiting = jobs.filter(j => statusOf(j) === 'ready').slice(0, 6);
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Hi, ${esc(first(u.name))}</h1><p class="lead">Proxa finds jobs that match your criteria and writes a resume for each one from your master resume. Nothing is used until you approve it.</p></div>
    <a class="btn pri" href="#/run">${icon('run')}Find and tailor</a></div>
  <div class="stats">${[['To review', n('ready'), 'file', 'wait'], ['Approved', n('approve'), 'check', 'good'], ['Check failed', n('check-failed'), 'alert', 'bad'], ['Skipped', n('skipped'), 'x', 'info']]
    .map(([k, v, i, c]) => `<div class="card stat"><div class="k"><span class="ib" style="background:var(--${c}-bg);color:var(--${c})">${icon(i)}</span>${k}</div><div class="v">${v}</div></div>`).join('')}</div>
  <div class="grid-2">
    <div class="card"><div class="card-h"><h3>Waiting for your decision</h3><a class="btn sm ghost" href="#/jobs">All jobs ${icon('right')}</a></div>
      <div style="padding-top:10px">${waiting.map(jrow).join('') || empty('file', 'Nothing to review', 'Run Find and tailor. Each resume that passes the truthfulness check lands here.')}</div></div>
    <div class="card"><div class="card-h"><h3>Getting started</h3></div><div class="card-b">${steps.map(([ok, t, s, href]) =>
      `<${href ? `a href="${href}"` : 'div'} class="check" style="color:inherit;text-decoration:none"><span class="tick ${ok ? 'done' : ''}">${icon('check')}</span><div class="grow"><b>${esc(t)}</b><span>${esc(s)}</span></div></${href ? 'a' : 'div'}>`).join('')}</div></div>
  </div></div>`;
}

/* ---------------- jobs ---------------- */
let jobsFilter = 'ready';
async function jobs() {
  const all = await counts();
  const F = [['ready', 'To review'], ['approve', 'Approved'], ['check-failed', 'Check failed'], ['refuse', 'Refused'], ['defer', 'Deferred'], ['skipped', 'Skipped'], ['all', 'All']];
  const shown = jobsFilter === 'all' ? all : all.filter(j => statusOf(j) === jobsFilter);
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Jobs</h1><p class="lead">Every job the loop saved. Open one to see its resume, where each line came from, and to decide.</p></div></div>
  <div class="toolbar"><div class="seg" role="tablist">${F.map(([k, t]) => `<button data-f="${k}" class="${k === jobsFilter ? 'on' : ''}">${t} <span class="muted">${k === 'all' ? all.length : all.filter(j => statusOf(j) === k).length}</span></button>`).join('')}</div></div>
  <div class="card">${shown.length ? `<div style="padding-top:6px">${shown.map(jrow).join('')}</div>` : empty('briefcase', 'No jobs here', all.length ? 'Try another filter.' : 'Run Find and tailor to fill this list.', all.length ? '' : `<a class="btn pri" href="#/run">${icon('run')}Find and tailor</a>`)}</div></div>`;
  $$('[data-f]').forEach(b => b.onclick = () => { jobsFilter = b.dataset.f; jobs(); });
}

/* ---------------- job page: the human gate ---------------- */
function printHtml(html, title) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  f.srcdoc = printable(html, title);
  f.onload = () => { const t = document.title; document.title = title; f.contentWindow.print(); document.title = t; setTimeout(() => f.remove(), 60000); };
  document.body.append(f);
}
async function jobPage(id) {
  const job = await db.jobGet(id); if (!job) { location.hash = '#/jobs'; return; }
  const master = await getMaster();
  const html = job.tailored && master ? renderResume(master, job.tailored) : '';
  const gate = job.decision ? await check(job.decision, { job, master, html }) : null;
  const title = `${master?.name || 'Resume'} - ${job.company}`, link = safeUrl(job.url), form = formUrl(job);
  const problems = job.problems || [];
  let tab = html ? 'resume' : 'jd';

  const decisionCard = () => {
    if (job.status === 'skipped' && (job.source === 'page' || job.source === 'feed')) return `<div class="card pad"><h3 style="font-size:14px">Not tailored yet</h3>
      <p class="t2" style="margin-top:6px;font-size:13px">${/^not tailored/.test(job.reason) ? `${esc(job.reason.replace(/^not tailored: /, 'Last try failed: '))}.` : `Your criteria would skip it: ${esc(job.reason)}.`} ${job.source === 'feed' ? 'You chose it in the feed' : 'You sent it from the extension'}, so you can still have Proxa write a resume for it.</p>
      <button class="btn pri" id="d-tailor" style="margin-top:14px" ${master ? '' : 'disabled'}>${icon('run')}Tailor this job</button></div>`;
    if (job.status === 'skipped') return `<div class="card pad"><h3 style="font-size:14px">Skipped by the loop</h3><p class="t2" style="margin-top:6px;font-size:13px">Reason: ${esc(job.reason)}. No resume was written and no Claude call was spent.</p></div>`;
    const d = job.decision, valid = gate?.valid;
    const state = !d ? `<p class="t2" style="font-size:13px">${job.status === 'ready' ? 'This resume passed the truthfulness check. Read it, then decide.' : 'This resume still fails the truthfulness check, so it cannot be approved. You can refuse or defer it.'}</p>`
      : d.decision === 'approve' ? (valid ? `<div class="banner info" style="margin:0">${icon('check')}<div class="grow">Approved ${esc(when(d.at))}. Valid until ${esc(when(Math.min(d.at, d.proposal.createdAt) + MAX_AGE_MS))}.</div></div>`
        : `<div class="banner bad" style="margin:0">${icon('alert')}<div class="grow">Approval no longer valid: ${esc(INVALID[gate.reason] || gate.reason)}. Review it again.</div></div>`)
      : `<p class="t2" style="font-size:13px">You ${d.decision === 'refuse' ? 'refused' : 'deferred'} this resume ${esc(when(d.at))}.</p>`;
    const canApprove = job.status === 'ready' && !!html && !(d?.decision === 'approve' && valid);
    return `<div class="card"><div class="card-h"><h3>Your decision</h3>${chip(job)}</div><div class="card-b">${state}
      <div class="flex wrapf" style="margin-top:14px">
        <button class="btn pri" id="d-approve" ${canApprove ? '' : 'disabled'}>${icon('check')}Approve</button>
        <button class="btn" id="d-refuse" ${d?.decision === 'refuse' ? 'disabled' : ''}>${icon('x')}Refuse</button>
        <button class="btn" id="d-defer" ${d?.decision === 'defer' ? 'disabled' : ''}>${icon('clock')}Defer</button>
      </div>
      <div class="flex wrapf" style="margin-top:10px">
        <button class="btn grow" id="d-pdf" ${valid ? '' : 'disabled'} title="${valid ? 'Save this resume as a PDF file' : 'Approve first'}">${icon('download')}Download PDF</button>
        <button class="btn grow" id="d-fill" ${valid && conn.extension ? '' : 'disabled'} title="${!valid ? 'Approve first' : !conn.extension ? 'Install the Proxa extension to autofill' : form ? 'Send to the Proxa extension and open the application form' : 'Send to the Proxa extension, then click Fill on the application form'}">${icon('autofill')}Autofill</button>
      </div>
      ${valid ? `<p class="hint" style="margin-top:10px">Autofill opens the application form. Click <b>Fill</b> in the Proxa side panel: it fills your contact details from your master and attaches this resume. Proxa never submits. You check the form and submit it yourself.</p>` : ''}
      <p class="hint" style="margin-top:10px">An approval is bound by SHA-256 to this exact resume, your master resume and this job posting. A change to any of them, or 24 hours, voids it.</p>
      ${d?.proposal?.resumeHash ? `<div class="muted" style="font:11px/1.6 var(--mono);margin-top:8px;word-break:break-all">resume ${esc(d.proposal.resumeHash.slice(0, 16))}<br>master ${esc(d.proposal.masterHash.slice(0, 16))}<br>job ${esc(d.proposal.jdHash.slice(0, 16))}</div>` : ''}
    </div></div>`;
  };
  const checkCard = () => job.status === 'skipped' ? '' : `<div class="card"><div class="card-h"><h3>Truthfulness check</h3><span class="chip ${problems.length ? 'c-rejected' : 'c-offer'}">${problems.length ? `${problems.length} problem${problems.length > 1 ? 's' : ''}` : 'Passed'}</span></div><div class="card-b">
    ${problems.length ? problems.map(p => `<div class="rule"><span class="st no">${icon('x')}</span><div class="grow"><b>${esc(p.rule)}</b> <span class="muted">${esc(p.where)}</span>${p.detail ? `<div class="t2">${esc(p.detail)}</div>` : ''}</div></div>`).join('')
      : `<div class="rule"><span class="st ok">${icon('check')}</span><div class="grow">Every line traces to a line of your master resume, with no new numbers, tools or skills, no dashes and no banned words.</div></div>`}
    ${job.repaired ? `<p class="hint">The first draft failed the check${Array.isArray(job.repaired) && job.repaired.length ? ` (${job.repaired.map(p => esc(p.rule + (p.detail ? ': ' + p.detail : ''))).join('; ')})` : ''}, so Proxa asked for one repair.</p>` : ''}
    ${(job.matched || []).length ? `<div class="sep"></div><div class="muted" style="font-size:12px;margin-bottom:6px">Skills this job asks for that you have</div><div class="flex wrapf" style="gap:6px">${job.matched.map(s => `<span class="chip plain c-approved">${esc(s)}</span>`).join('')}</div>` : ''}
    ${job.provider === 'replay' ? `<p class="hint">Written by the Replay model, a seeded stand-in, not Claude.</p>` : ''}</div></div>`;
  const sources = () => {
    const rows = [];
    for (const [kind, list] of [['experience', master.experience], ['projects', master.projects]]) for (const e of job.tailored[kind] || []) {
      const me = list.find(x => x.id === e.id);
      rows.push(`<h4 style="margin:14px 0 6px;font-size:13px">${esc(me ? (me.title ? `${me.title}, ${me.company}` : me.name) : e.id)}</h4>`);
      for (const b of e.bullets || []) {
        const src = me?.bullets.find(x => x.id === b.src), bad = problems.filter(p => p.where === `${kind}:${e.id}:${b.src}`);
        rows.push(`<div class="rule"><span class="st ${bad.length || !src ? 'no' : 'ok'}">${icon(bad.length || !src ? 'x' : 'check')}</span><div class="grow"><div>${esc(b.text)}</div><div class="muted" style="font-size:12px;margin-top:3px">${src ? `From your master: ${esc(src.text)}` : `No master line ${esc(b.src)}`}</div>${bad.map(p => `<div style="color:var(--bad);font-size:12px">${esc(p.rule)}${p.detail ? ': ' + esc(p.detail) : ''}</div>`).join('')}</div></div>`);
      }
    }
    return `<div class="card pad">${rows.join('')}</div>`;
  };
  view.innerHTML = `<div class="fade">
  <a class="crumb" href="#/jobs">${icon('left')}Jobs</a>
  <div class="head"><div class="flex" style="gap:14px">${logoSq(job.company)}<div><h1>${esc(job.title)}</h1><p class="lead">${esc(job.company)}${job.location ? ' · ' + esc(job.location) : ''}${link ? ` · <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">View posting ${icon('external')}</a>` : ''}</p></div></div></div>
  ${!master ? `<div class="banner warn">${icon('alert')}<div class="grow">You have no confirmed master resume, so this resume cannot be shown or approved.</div><a class="btn sm" href="#/master">Master resume</a></div>` : ''}
  <div class="detail"><div style="display:flex;flex-direction:column;gap:16px">${decisionCard()}${trackCard(job)}${checkCard()}</div>
  <div><div class="tabs" role="tablist">${html ? '<button data-t="resume">Resume</button><button data-t="src">Where each line came from</button>' : ''}<button data-t="jd">Job posting</button>${job.raw ? '<button data-t="raw">Model output</button>' : ''}</div><div id="tabbody"></div></div></div></div>`;
  const renderTab = () => {
    $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const tb = $('#tabbody');
    // No allow-scripts: nothing in the preview can run. allow-same-origin keeps the frame in-process so it lays out at
    // the page's scale (an opaque-origin frame was laid out 1.25x too wide under Windows display scaling in testing).
    if (tab === 'resume') { tb.innerHTML = `<div class="paper-wrap"><iframe class="paper" sandbox="allow-same-origin" title="Resume preview"></iframe></div>`; $('.paper').srcdoc = printable(html, title); }
    if (tab === 'src') tb.innerHTML = sources();
    if (tab === 'jd') tb.innerHTML = `<div class="card pad"><div class="jd">${esc(job.description || 'No description.')}</div></div>`;
    if (tab === 'raw') tb.innerHTML = `<div class="card pad"><p class="hint" style="margin:0 0 10px">The model's last answer, exactly as received. It is data: Proxa renders the resume itself and never runs this text.</p><div class="jd" style="font:12px/1.6 var(--mono)">${esc(job.raw)}</div></div>`;
  };
  $$('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; renderTab(); });
  renderTab();
  const decideAs = async kind => {
    try {
      const fresh = await db.jobGet(id), m = await getMaster();
      if (kind === 'approve' && (fresh.tailored && m ? renderResume(m, fresh.tailored) : '') !== html) { toast('The resume changed while you were reading. Review it again.', 'err'); return jobPage(id); }
      // The proposal hashes the HTML this page showed, so the approval is of exactly what was seen.
      let p;
      try { p = await makeProposal({ job: fresh, master: m, html }); }
      catch (e) { if (kind === 'approve') throw e; p = { jobId: id, resumeHash: '', masterHash: '', jdHash: '', createdAt: Date.now() }; }
      fresh.decision = decide(p, kind);
      await db.jobPut(fresh); counts();
      await unstage({ jobId: id });   // any new decision voids a handoff made from the old one
      toast({ approve: 'Approved. Download is now enabled.', refuse: 'Refused', defer: 'Deferred' }[kind]);
      jobPage(id);
    } catch (e) { toast(e.message, 'err'); }
  };
  bindTrack(job, () => jobPage(id));
  $('#d-tailor') && ($('#d-tailor').onclick = async () => {
    const b = $('#d-tailor'); b.disabled = true; b.innerHTML = '<span class="spin"></span>Tailoring';
    try { const st = await tailorPageJob(id); toast(st === 'ready' ? 'Ready for your review' : 'The resume still fails the truthfulness check'); }
    catch (e) { toast(e.message, 'err'); }
    jobPage(id);
  });
  $('#d-approve') && ($('#d-approve').onclick = () => decideAs('approve'));
  $('#d-refuse') && ($('#d-refuse').onclick = () => decideAs('refuse'));
  $('#d-defer') && ($('#d-defer').onclick = () => decideAs('defer'));
  // Both buttons check the approval again at the moment of use, against the job, master and resume as they are now.
  const current = async () => { const fresh = await db.jobGet(id), m = await getMaster(); return { job: fresh, master: m, html: fresh.tailored && m ? renderResume(m, fresh.tailored) : '' }; };
  const invalid = reason => { toast(`Approval no longer valid: ${INVALID[reason] || reason}`, 'err'); jobPage(id); };
  $('#d-pdf') && ($('#d-pdf').onclick = async () => {
    const c = await current(), g = await check(c.job.decision, c);
    if (!g.valid) return invalid(g.reason);
    let bytes;
    try { bytes = resumePdf(c.master, c.job.tailored); } catch { return printHtml(c.html, title); }   // a character the PDF font lacks: print instead
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    a.download = `${title.replace(/[^\w .()-]/g, '')}.pdf`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });
  $('#d-fill') && ($('#d-fill').onclick = async () => {
    const c = await current();
    try {
      const rec = await handoff({ ...c, decision: c.job.decision, pdf: resumePdf(c.master, c.job.tailored), answers: await db.kvGet('answers', {}), bannedWords: (await db.getSettings()).bannedWords });
      await bridge.call('handoff', rec, 10000);
      if (rec.formUrl) window.open(rec.formUrl, '_blank', 'noopener');
      toast(rec.formUrl ? 'Sent to the Proxa extension. On the form, open the side panel and click Fill.' : 'Sent to the Proxa extension. Open the application form, then click Fill in the side panel.');
    } catch (e) { e.reason ? invalid(e.reason) : toast(e.message, 'err'); }
  });
}

/* ---------------- agent feed (C10) ---------------- */
// Matching jobs from the public boards, ranked by skill overlap with the master. No model call until you click Tailor.
let feedRun = null;   // { running, msg }
async function feed() {
  const master = await getMaster(), criteria = await getCriteria(), saved = await db.kvGet('feed', null);
  const have = new Set((await db.jobsAll()).map(j => j.id));
  const items = master && saved ? rankFeed(saved.jobs, master, criteria) : [];
  const chips = (xs, cls) => xs.map(x => `<span class="chip plain ${cls}">${esc(x)}</span>`).join('');
  const row = ({ job: j, fit: f }) => `<article class="fd-row">
      <div class="fd-score${f.score === null ? ' none' : ''}" title="Skill overlap with your master resume"><b>${f.score === null ? '-' : `${f.score}%`}</b><span>overlap</span></div>
      <div class="grow fd-main"><a class="fd-title" href="${esc(safeUrl(j.url))}" target="_blank" rel="noopener noreferrer">${esc(j.title)}</a>
        <span class="s">${esc(j.company)}${j.location ? ` · ${esc(j.location.split(/[;]/)[0])}` : ''}${j.posted ? ` · posted ${esc(ago(j.posted))}` : ''}</span>
        <div class="fd-chips">${chips(f.matched, 'c-approved')}${chips(f.missing, 'fd-gap')}${chips(f.flags, '')}</div></div>
      ${have.has(j.id) ? `<a class="btn sm" href="#/job/${encodeURIComponent(j.id)}">Open</a>` : `<button class="btn sm pri" data-tailor="${esc(j.id)}" ${master ? '' : 'disabled'}>${icon('run')}Tailor</button>`}</article>`;
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Feed</h1><p class="lead">Jobs from public company boards that pass your criteria, ranked by how many of the skills they name are in your master resume. Finding them costs no Claude call; Tailor writes a resume you then approve.</p></div>
    <button class="btn pri" id="fd-go" ${master && !feedRun?.running ? '' : 'disabled'}>${feedRun?.running ? '<span class="spin"></span>Searching' : `${icon('search')}Find matches`}</button></div>
  ${master ? '' : `<div class="banner warn">${icon('alert')}<div class="grow">Confirm your master resume first. The feed ranks jobs against it.</div><a class="btn sm" href="#/master">Master resume</a></div>`}
  <p class="hint" id="fd-status" style="margin:-4px 0 14px">${feedRun?.running ? esc(feedRun.msg) : saved ? `Last search ${esc(ago(saved.at))}: ${esc(saved.boards)} boards read, ${esc(saved.jobs.length)} jobs passed your screens, ${items.length} shown. Criteria are on <a href="#/run">Find and tailor</a>.` : ''}</p>
  <div class="card">${items.length ? `<div class="fd-list">${items.map(row).join('')}</div><p class="hint" style="padding:0 20px 16px">Filled skills are in your master. Dashed ones the posting names and your master does not show: gaps for you to judge, never added to a resume.</p>`
    : empty('target', saved ? 'No matches this time' : 'No search yet', saved ? 'Loosen your criteria on Find and tailor, then search again.' : 'Click Find matches. Proxa reads the public boards on your criteria and ranks what it finds.')}</div></div>`;
  $('#fd-go').onclick = async () => {
    if (feedRun?.running) return;
    feedRun = { running: true, msg: 'Starting' };
    const status = m => { feedRun.msg = m; const el = $('#fd-status'); if (el && location.hash.startsWith('#/feed')) el.textContent = m; };
    if (location.hash.startsWith('#/feed')) feed();
    try {
      const res = await searchBoards({ ...criteria, sources: { boards: true, simplify: false } }, status);
      await db.kvSet('feed', { at: Date.now(), boards: res.stats.boards, jobs: res.jobs.map(j => ({ id: j.id, title: j.title, company: j.company, location: j.location || '', url: safeUrl(j.url), posted: j.posted || 0, description: String(j.description || '').slice(0, 30000) })) });
    } catch (e) { toast(e.message, 'err'); }
    feedRun = null;
    if (location.hash.startsWith('#/feed')) feed(); else toast('Feed search finished');
  };
  $$('[data-tailor]').forEach(b => b.onclick = async () => {
    const it = items.find(x => x.job.id === b.dataset.tailor); if (!it) return;
    b.disabled = true; b.innerHTML = '<span class="spin"></span>Tailoring';
    const j = it.job;
    await db.jobPut({ ...j, source: 'feed', status: 'skipped', reason: 'not tailored yet', tailored: null, raw: '', problems: [], matched: it.fit.matched, repaired: null, added: Date.now() });
    try { const st = await tailorPageJob(j.id); toast(st === 'ready' ? 'Ready for your review' : 'The resume still fails the truthfulness check'); }
    catch (e) { const rec = await db.jobGet(j.id); await db.jobPut({ ...rec, reason: `not tailored: ${e.message}` }); toast(e.message, 'err'); }
    counts();
    location.hash = `#/job/${encodeURIComponent(j.id)}`;
  });
}

/* ---------------- application tracker (C9) ---------------- */
// Where each approved job stands. The user moves a job when something happens; Proxa never applies or contacts anyone.
const STAGE_LABEL = { approved: 'Approved', applied: 'Applied', interviewing: 'Interviewing', offer: 'Offer', rejected: 'Rejected', withdrawn: 'Withdrawn' };
const STAGE_CHIP = { approved: 'c-queued', applied: 'c-approved', interviewing: 'c-ready', offer: 'c-offer', rejected: 'c-rejected', withdrawn: 'c-queued' };
const daysAgo = d => (d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`);
const stageSelect = (job, id) => `<select class="tk-move" id="${id}" data-job="${esc(job.id)}" aria-label="Stage of ${esc(job.title)} at ${esc(job.company)}">${STAGES.map(s => `<option value="${s}" ${stageOf(job) === s ? 'selected' : ''}>${STAGE_LABEL[s]}</option>`).join('')}</select>`;
async function moveJob(id, stage) {
  const job = await db.jobGet(id);
  const track = moveTo(job, stage);
  if (track === job.track) return false;
  await db.jobPut({ ...job, track });
  toast(`${job.title} at ${job.company}: ${STAGE_LABEL[stage]}`);
  return true;
}
function trackCard(job) {
  const stage = stageOf(job);
  if (!stage) return '';
  const hist = job.track?.history || [];
  return `<div class="card"><div class="card-h"><h3>Tracker</h3><span class="chip ${STAGE_CHIP[stage]}">${STAGE_LABEL[stage]}</span></div><div class="card-b">
    <label class="f" for="tk-stage">Where it stands</label>${stageSelect(job, 'tk-stage')}
    ${hist.length ? `<ol class="tk-hist">${[...hist].reverse().map(h => `<li><b>${esc(STAGE_LABEL[h.stage] || h.stage)}</b><span>${esc(when(h.at))}</span></li>`).join('')}</ol>` : '<p class="hint">Not applied yet. After you submit the form yourself, set it to Applied here, or click "I submitted it" in the Proxa side panel.</p>'}
    <label class="f" for="tk-notes">Notes</label><textarea id="tk-notes" rows="3" maxlength="2000" placeholder="Recruiter, interview dates, what to follow up">${esc(job.track?.notes || '')}</textarea>
    <div class="hint">Saved in this browser only. Proxa never contacts the company.</div></div></div>`;
}
function bindTrack(job, redraw) {
  const sel = $('#tk-stage'), notes = $('#tk-notes');
  if (sel) sel.onchange = async () => { try { if (await moveJob(job.id, sel.value)) redraw(); } catch (e) { toast(e.message, 'err'); } };
  if (notes) notes.onchange = async () => { const fresh = await db.jobGet(job.id); await db.jobPut({ ...fresh, track: setNotes(fresh, notes.value) }); toast('Notes saved'); };
}
async function tracker() {
  const all = await db.jobsAll(), cols = board(all), sum = summary(all), follow = cols.flatMap(c => c.cards).filter(c => c.followUp).length;
  const tracked = cols.reduce((n, c) => n + c.cards.length, 0);
  const card = c => `<article class="tk-card${c.followUp ? ' due' : ''}">
      <a class="tk-title" href="#/job/${encodeURIComponent(c.job.id)}">${esc(c.job.title)}</a>
      <span class="tk-co">${esc(c.job.company)}${c.job.location ? ` · ${esc(c.job.location.split(/[;]/)[0])}` : ''}</span>
      <span class="tk-when">${esc(STAGE_LABEL[c.stage])} ${esc(daysAgo(c.days))}${c.followUp ? ' <span class="chip c-ready">Follow up</span>' : ''}</span>
      ${c.job.track?.notes ? `<p class="tk-note">${esc(c.job.track.notes)}</p>` : ''}
      ${stageSelect(c.job, `mv-${encodeURIComponent(c.job.id)}`)}</article>`;
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Tracker</h1><p class="lead">Every job whose resume you approved, and where it stands. Proxa never applies: move a job when something happens.</p></div>
    <button class="btn" id="tk-csv" ${tracked ? '' : 'disabled'}>${icon('download')}Download CSV</button></div>
  <div class="stats">${[['Applied this week', sum.appliedThisWeek, 'calendar', 'info'], ['Interviewing', sum.interviewing, 'users', 'wait'], ['Offers', sum.offer, 'award', 'good'], ['To follow up', follow, 'clock', 'bad']]
    .map(([k, v, i, c]) => `<div class="card stat"><div class="k"><span class="ib" style="background:var(--${c}-bg);color:var(--${c})">${icon(i)}</span>${k}</div><div class="v">${v}</div></div>`).join('')}</div>
  ${tracked ? `<div class="tk-board">${cols.map(c => `<section class="tk-col" aria-labelledby="col-${c.key}"><h2 id="col-${c.key}">${esc(c.title)}<span>${c.cards.length}</span></h2>${c.cards.map(card).join('') || '<p class="tk-empty">None</p>'}</section>`).join('')}</div>`
    : `<div class="card">${empty('board', 'Nothing to track yet', 'Approve a resume on a job page. It appears here, ready for you to apply.', `<a class="btn pri" href="#/jobs">${icon('briefcase')}Jobs</a>`)}</div>`}
  <p class="hint" style="margin-top:14px">An applied job with no news for 14 days is marked Follow up. That is a note for you; Proxa sends nothing.</p></div>`;
  $$('.tk-board .tk-move').forEach(sel => sel.onchange = async () => { try { if (await moveJob(sel.dataset.job, sel.value)) tracker(); } catch (e) { toast(e.message, 'err'); } });
  $('#tk-csv').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(all)], { type: 'text/csv' }));
    a.download = `proxa-applications-${localDay(Date.now())}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
}

/* ---------------- a job sent from the extension (C8d) ---------------- */
// The side panel keeps one pending job; this page takes it, saves it as a job (the same address is the same job) and
// tailors it through tailorOne, the loop's own path, then opens it for the C2 gate. A job the C5 screens drop is saved
// as skipped and tailored only when the user asks on its page.
const pageJobId = async url => `pg:${(await sha256(url)).slice(0, 24)}`;
async function tailorPageJob(id) {
  const job = await db.jobGet(id), master = await getMaster(), s = await db.getSettings();
  if (!master) throw new Error('Confirm your master resume first');
  const r = await tailorOne({ job, master, ask, bannedWords: s.bannedWords });
  const { decision, ...rest } = job;   // a new resume needs a new decision
  await db.jobPut({ ...rest, status: r.status, reason: '', tailored: r.tailored, raw: r.raw, problems: r.problems, matched: fit(job, master).matched,
    repaired: r.firstProblems, provider: s.provider, added: Date.now() });
  counts();
  if (r.repairError) toast(`The repair call failed (${r.repairError.message}), so the first draft is kept`, 'err');
  return r.status;
}
async function inbox() {
  const box = (h, body) => { view.innerHTML = `<div class="fade"><div class="head"><div><h1>${esc(h)}</h1></div></div><div class="card pad inbox">${body}</div></div>`; };
  const master = await getMaster();
  if (!master) return box('Job from the extension', `<p class="t2">Confirm your master resume first. Every tailored resume is built only from it. The job stays in the extension for an hour.</p><a class="btn pri" href="#/master" style="margin-top:14px">${icon('file')}Master resume</a>`);
  box('Job from the extension', '<p class="flex t2"><span class="spin"></span>Taking the job from the Proxa extension</p>');
  let j = null;
  try { await bridge.call('here', {}, 1500); j = await bridge.call('inbox', {}, 5000); } catch { j = null; }
  if (!j || !safeUrl(j.url)) {
    return box('Nothing waiting', `<p class="t2">No job is waiting from the extension. Open a job posting, then in the Proxa side panel click <b>Read this job</b> and <b>Tailor in Proxa</b>. A job sent there waits for one hour.</p><a class="btn" href="#/jobs" style="margin-top:14px">${icon('briefcase')}Jobs</a>`);
  }
  const id = await pageJobId(j.url), old = await db.jobGet(id);
  const open = () => location.replace(`#/job/${encodeURIComponent(id)}`);
  if (old && old.description === j.description && old.status !== 'skipped') { toast('You already have this job. Here is its resume.'); return open(); }
  const criteria = await getCriteria(), f = fit(j, master, criteria);
  await db.jobPut({ id, company: j.company, title: j.title, location: j.location || '', url: safeUrl(j.url), description: j.description, posted: j.posted || 0,
    source: 'page', from: j.from, status: 'skipped', reason: f.reason || 'not tailored yet', tailored: null, raw: '', problems: [], matched: f.matched, repaired: null, added: Date.now() });
  counts();
  if (f.reason) { toast(`Saved. Your criteria would skip it: ${f.reason}`); return open(); }
  box(`Tailoring for ${j.title}`, `<p class="flex t2"><span class="spin"></span>Writing a resume for ${esc(j.title)} at ${esc(j.company)} from your master resume, then checking every line</p>`);
  try { const st = await tailorPageJob(id); toast(st === 'ready' ? 'Ready for your review' : 'The resume still fails the truthfulness check'); }
  catch (e) { const rec = await db.jobGet(id); await db.jobPut({ ...rec, reason: `not tailored: ${e.message}` }); toast(e.message, 'err'); }
  open();
}

/* ---------------- find and tailor: the loop ---------------- */
let run = null;   // { running, lines: [{t, kind}], result }
const TOOLS = ['search_jobs', 'read_job', 'ask_claude', 'save_local'];
const stepLine = e => {
  const j = e.job ? `${e.job.title} at ${e.job.company}${e.job.location ? ` (${e.job.location.split(/[;,]/)[0]})` : ''}` : '';
  switch (e.type) {
    case 'observe': return ['Searching the company boards', ''];
    case 'found': return [`${e.count} jobs passed the title, location and date screens`, ''];
    case 'skip': return [`Skipped ${j}: ${e.reason}`, 'muted'];
    case 'tailor': return [`Tailoring for ${j} (your matching skills: ${e.matched.join(', ')})`, ''];
    case 'repair': return [`The check found ${e.problems.length} problem${e.problems.length > 1 ? 's' : ''}: ${e.problems.slice(0, 3).map(p => p.rule).join(', ')}. Asking for one repair`, 'warn'];
    case 'ready': return [`Ready for your review: ${j}`, 'good'];
    case 'check-failed': return [`Still fails the check after one repair: ${j}`, 'bad'];
    case 'error': return [`Error${j ? ' on ' + j : ''}: ${e.error}`, 'bad'];
    case 'stop': return [`Stopped: ${STOP[e.stop] || e.stop}. ${e.attempted} tailored, ${e.calls} Claude calls, ${e.reads} job reads.`, 'strong'];
  }
  return [e.type, ''];
};
async function startRun() {
  const master = await getMaster(); if (!master) return toast('Confirm your master resume first', 'err');
  await saveCriteriaForm();
  const criteria = await getCriteria(), budget = await getBudget(), s = await db.getSettings();
  const seen = new Set(await db.kvGet('seen', [])), toolLog = [], runId = uid(), at = Date.now(), repaired = new Map();   // job id -> the first draft's problems
  run = { running: true, lines: [], result: null };
  const line = (t, kind = '') => { run.lines.push({ t, kind }); if (onRun()) drawRun(); };
  const invoke = guard({
    search_jobs: async c => (await searchBoards({ ...c, sources: { boards: true, simplify: false } }, m => line(m, 'muted'))).jobs,
    read_job: async j => { if (j.board !== 'greenhouse') throw new Error('No reader for this board'); return greenhouseDetail(j); },
    ask_claude: req => ask(req),
    save_local: async rec => {
      const j = rec.job;
      await db.jobPut({ id: j.id, company: j.company, title: j.title, location: j.location || '', url: safeUrl(j.url), description: j.description || '', posted: j.posted || 0,
        status: rec.status, reason: rec.reason || '', tailored: rec.tailored || null, raw: rec.raw || '', problems: rec.problems || [], matched: rec.matched || [],
        repaired: repaired.get(j.id) || null, provider: s.provider, runId, added: Date.now() });
    },
  }, TOOLS, toolLog);
  drawRun();
  let result;
  try {
    result = await runLoop({ criteria, master, invoke, bannedWords: s.bannedWords, budget, seen, onStep: e => { if (e.type === 'repair') repaired.set(e.job.id, e.problems); const [t, k] = stepLine(e); line(t, k); } });
  } catch (e) { result = { stop: 'crashed', error: e.message, calls: 0, reads: 0, attempted: 0 }; line(`The run crashed: ${e.message}`, 'bad'); }
  // ponytail: seen is saved when the run ends; closing the tab mid-run means those jobs can be tailored again next run.
  if (result.seen) await db.kvSet('seen', [...result.seen]);
  const runs = await db.kvGet('runs', []);
  runs.unshift({ id: runId, at, ended: Date.now(), provider: s.provider, stop: result.stop, error: result.error || '', calls: result.calls, reads: result.reads, attempted: result.attempted, criteria, budget, tools: toolLog, lines: run.lines.map(l => l.t) });
  await db.kvSet('runs', runs.slice(0, 50));
  run.running = false; run.result = result; counts();
  if (onRun()) runPage(); else toast(`Find and tailor finished: ${STOP[result.stop] || result.stop}`);
}
const onRun = () => location.hash.startsWith('#/run');
function drawRun() {
  const box = $('#runlog'); if (!box || !run) return;
  const color = { good: 'var(--good)', bad: 'var(--bad)', warn: 'var(--wait)', muted: 'var(--text-3)', strong: 'var(--text)' };
  box.innerHTML = run.lines.map(l => `<div style="padding:3px 0;color:${color[l.kind] || 'var(--text-2)'};${l.kind === 'strong' ? 'font-weight:600' : ''}">${esc(l.t)}</div>`).join('') + (run.running ? '<div class="flex" style="padding-top:6px;color:var(--accent)"><span class="spin"></span>Working</div>' : '');
  box.scrollTop = box.scrollHeight;
  const b = $('#go'); if (b) { b.disabled = run.running; b.innerHTML = run.running ? '<span class="spin"></span>Running' : `${icon('run')}Find and tailor`; }
}
async function saveCriteriaForm() {
  const f = $('#critform'); if (!f) return;
  const v = id => $(`#${id}`), num = id => Number(v(id).value);
  await db.kvSet('criteria', { roles: v('c-roles').value, exclude: v('c-exclude').value, skipCompanies: v('c-skip').value, hours: num('c-hours'), maxYears: num('c-years'),
    usOnly: v('c-us').checked, skipDefense: v('c-def').checked, minSkills: num('c-min'), boards: v('c-boards').value });
  await db.kvSet('budget', { maxJobs: num('b-jobs'), maxCalls: num('b-calls'), maxReads: num('b-reads'), maxMs: num('b-min') * 60e3 });
  syncExt();
}
async function runPage() {
  const master = await getMaster(), c = await getCriteria(), b = await getBudget(), runs = await db.kvGet('runs', []);
  const field = (id, label, val, hint = '', type = 'text') => `<div><label class="f" for="${id}">${label}</label><input id="${id}" type="${type}" value="${esc(val)}" ${type === 'number' ? 'min="0"' : ''}>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Find and tailor</h1><p class="lead">Proxa reads public job boards, keeps the jobs that match your criteria and your skills, and writes a resume for each one. It stops at your limits. It never applies, emails or posts anything.</p></div>
    <button class="btn pri" id="go" ${master ? '' : 'disabled'}>${icon('run')}Find and tailor</button></div>
  ${master ? '' : `<div class="banner warn">${icon('alert')}<div class="grow">Confirm your master resume first. Every tailored resume is built only from it.</div><a class="btn sm" href="#/master">Master resume</a></div>`}
  <div class="grid-2">
    <form class="card" id="critform" autocomplete="off"><div class="card-h"><h3>The jobs you are looking for</h3><button class="btn sm ghost" type="button" id="c-reset">${icon('refresh')}Defaults</button></div><div class="card-b" style="padding-top:0">
      <label class="f" for="c-roles">Job titles to include</label><textarea id="c-roles" rows="2">${esc(c.roles)}</textarea><div class="hint">Comma separated. A job's title must contain one of these.</div>
      <label class="f" for="c-exclude">Words that rule a title out</label><textarea id="c-exclude" rows="2">${esc(c.exclude)}</textarea>
      <div class="row2">${field('c-hours', 'Posted within (hours)', c.hours, '0 means any age', 'number')}${field('c-years', 'Most years of experience asked', c.maxYears, '', 'number')}</div>
      <div class="row2">${field('c-min', 'Skills that must match', c.minSkills, 'From your master resume', 'number')}${field('c-skip', 'Companies to skip', c.skipCompanies)}</div>
      <label class="f" style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" id="c-us" ${c.usOnly ? 'checked' : ''} style="width:auto">Only jobs in the United States</label>
      <label class="f" style="display:flex;gap:8px;align-items:center;font-weight:500;margin-top:6px"><input type="checkbox" id="c-def" ${c.skipDefense ? 'checked' : ''} style="width:auto">Skip defense employers</label>
      <label class="f" for="c-boards">Company boards</label><textarea id="c-boards" rows="3" style="font:12px/1.5 var(--mono)">${esc(c.boards)}</textarea><div class="hint">greenhouse:token, lever:token or ashby:token. Public job JSON only.</div>
    </div></form>
    <div style="display:flex;flex-direction:column;gap:16px">
      <div class="card" id="budgetcard"><div class="card-h"><h3>Limits for one run</h3></div><div class="card-b" style="padding-top:0">
        <div class="row2">${field('b-jobs', 'Resumes to write', b.maxJobs, '', 'number')}${field('b-calls', 'Claude calls', b.maxCalls, 'One per resume, two with a repair', 'number')}</div>
        <div class="row2">${field('b-reads', 'Job pages to read', b.maxReads, '', 'number')}${field('b-min', 'Minutes', Math.round(b.maxMs / 60e3), '', 'number')}</div>
      </div></div>
      <div class="card"><div class="card-h"><h3>This run</h3></div><div class="card-b"><div id="runlog" style="font-size:12.5px;max-height:340px;overflow:auto">${run ? '' : '<div class="muted">Not started. Each step appears here as it happens.</div>'}</div></div></div>
    </div>
  </div>
  <div class="card" style="margin-top:16px"><div class="card-h"><h3>Past runs</h3><span class="muted" style="font-size:12px">Every tool call is logged, allowed or not</span></div><div class="card-b" style="padding:8px 0 4px;overflow-x:auto">
    ${runs.length ? `<table class="tbl" style="width:100%"><thead><tr><th>Started</th><th>Model</th><th>Why it stopped</th><th>Tailored</th><th>Claude calls</th><th>Tool calls</th></tr></thead><tbody>${runs.map((r, i) => `<tr data-run="${i}" tabindex="0"><td>${esc(when(r.at))}</td><td>${r.provider === 'replay' ? 'Replay' : 'Claude'}</td><td>${esc(STOP[r.stop] || r.stop)}</td><td>${esc(r.attempted)}</td><td>${esc(r.calls)}</td><td>${esc(r.tools.length)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted" style="padding:6px 18px 12px">No runs yet.</div>'}
  </div></div></div>`;
  drawRun();
  $('#go').onclick = () => { if (!run?.running) startRun(); };
  $('#critform').onchange = $('#budgetcard').onchange = () => saveCriteriaForm();
  $('#c-reset').onclick = async () => { await db.kvSet('criteria', {}); syncExt(); runPage(); toast('Criteria reset to the defaults'); };
  $$('[data-run]').forEach(tr => tr.onclick = tr.onkeydown = e => {
    if (e.type === 'keydown' && e.key !== 'Enter') return;
    const r = runs[Number(tr.dataset.run)];
    modal(`Run of ${when(r.at)}`, `<p class="t2" style="font-size:13px">${esc(STOP[r.stop] || r.stop)}${r.error ? ': ' + esc(r.error) : ''}. ${esc(r.attempted)} tailored, ${esc(r.calls)} Claude calls, ${esc(r.reads)} job reads.</p>
      <h4 style="margin:14px 0 6px;font-size:13px">Tool calls (policy log)</h4><div style="font:12px/1.7 var(--mono);max-height:220px;overflow:auto">${r.tools.map(t => `<div style="color:${t.allowed ? (t.error ? 'var(--wait)' : 'var(--text-2)') : 'var(--bad)'}">${esc(new Date(t.at).toLocaleTimeString())} ${esc(t.tool)} ${t.allowed ? 'allowed' : 'DENIED'}${t.error ? ' error: ' + esc(t.error) : ''}</div>`).join('')}</div>
      <h4 style="margin:14px 0 6px;font-size:13px">Steps</h4><div style="font-size:12.5px;max-height:220px;overflow:auto">${r.lines.map(l => `<div style="padding:2px 0">${esc(l)}</div>`).join('')}</div>`);
  });
}

/* ---------------- master resume ---------------- */
let ed = null;   // the master being edited: plain strings, bullets one per line
const toEditable = m => ({ ...m, skills: m.skills.join(', '), experience: m.experience.map(e => ({ ...e, bullets: e.bullets.map(b => b.text).join('\n') })),
  projects: m.projects.map(p => ({ ...p, bullets: p.bullets.map(b => b.text).join('\n') })), education: m.education.map(e => ({ ...e })) });
const fromEditable = e => normalizeMaster({ ...e, experience: e.experience.map(x => ({ ...x, bullets: x.bullets.split('\n') })), projects: e.projects.map(x => ({ ...x, bullets: x.bullets.split('\n') })) });
const place = w => String(w).replace(/^e(\d+)(?:b(\d+))?$/, (_, e, b) => `Role ${e}${b ? `, bullet ${b}` : ''}`).replace(/^p(\d+)(?:b(\d+))?$/, (_, p, b) => `Project ${p}${b ? `, bullet ${b}` : ''}`).replace(/^\w/, c => c.toUpperCase());
const setPath = (o, path, v) => { const ks = path.split('.'); let x = o; for (const k of ks.slice(0, -1)) x = x[k]; x[ks.at(-1)] = v; };

async function master() {
  const saved = await db.kvGet('master'), draft = await db.kvGet('draft');
  if (draft) return masterEditor(draft);
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Master resume</h1><p class="lead">The only source of facts. Every tailored resume is built from it, and the truthfulness check compares every line against it.</p></div>
    ${saved ? `<div class="flex"><button class="btn" id="m-edit">${icon('edit')}Edit</button><button class="btn pri" id="m-new">${icon('upload')}Upload a new resume</button></div>` : ''}</div>
  ${saved ? masterView(saved) : ''}
  <div class="card" id="uploader" ${saved ? 'hidden' : ''} style="${saved ? 'margin-top:16px' : ''}"><div class="card-h"><h3>Upload your resume</h3></div><div class="card-b">
    <p class="t2" style="font-size:13px;margin-bottom:12px">PDF, DOCX or TXT. The file is read in this browser and not stored; Proxa keeps only its text. Claude copies the facts into a structured master, then you check it.</p>
    <input type="file" id="m-file" accept=".pdf,.docx,.txt,.md,application/pdf,text/plain" aria-label="Resume file">
    <label class="f" for="m-text">Or paste the text</label><textarea id="m-text" rows="8" placeholder="Paste your resume here"></textarea>
    <div class="flex wrapf" style="margin-top:14px"><button class="btn pri" id="m-read">${icon('read')}Read my resume</button><button class="btn ghost" id="m-sample">Paste the sample resume</button><a class="btn ghost" href="../sample/alex-rivera-resume.pdf" download>${icon('download')}Sample PDF</a><span id="m-status" class="muted" style="font-size:12.5px"></span></div>
  </div></div></div>`;
  $('#m-new') && ($('#m-new').onclick = () => { $('#uploader').hidden = false; $('#uploader').scrollIntoView({ behavior: 'smooth' }); });
  $('#m-edit') && ($('#m-edit').onclick = async () => { await db.kvSet('draft', { master: saved.master, text: saved.text, fileName: saved.fileName, at: Date.now(), edit: true }); master(); });
  $('#m-sample').onclick = () => { $('#m-text').value = DEMO_RESUME_TEXT; $('#m-file').value = ''; };
  $('#m-read').onclick = async () => {
    const btn = $('#m-read'), status = $('#m-status'), file = $('#m-file').files[0];
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Reading';
    try {
      status.textContent = file ? `Reading ${file.name}` : '';
      const text = file ? await extractText(file) : $('#m-text').value.trim();
      if (text.length < 80) throw new Error('That is too little text for a resume. Upload the file or paste the full text.');
      status.textContent = 'Asking Claude to copy the facts into your master resume';
      const parsed = parseTailored(await ask(masterPrompt(text)));
      if (!parsed) throw new Error('Claude did not return a resume. Try again.');
      await db.kvSet('draft', { master: normalizeMaster(parsed), text, fileName: file?.name || '', at: Date.now() });
      master();
    } catch (e) { toast(e.message, 'err'); status.textContent = ''; btn.disabled = false; btn.innerHTML = `${icon('read')}Read my resume`; }
  };
}
function masterView(saved) {
  const m = saved.master;
  return `<div class="card"><div class="card-h"><h3>${esc(m.name)}</h3><span class="chip c-offer">Confirmed ${esc(ago(saved.confirmedAt))}</span></div><div class="card-b">
    <p class="t2" style="font-size:13px">${esc([m.email, m.phone, m.location, m.links].filter(Boolean).join(' | '))}</p>
    ${m.summary ? `<p style="margin-top:10px;font-size:13.5px">${esc(m.summary)}</p>` : ''}
    ${m.experience.map(e => `<h4 style="margin:16px 0 4px;font-size:13.5px">${esc(e.title)}, ${esc(e.company)} <span class="muted" style="font-weight:400">${esc(e.dates)}</span></h4><ul style="margin:0;padding-left:18px;font-size:13px">${e.bullets.map(b => `<li>${esc(b.text)}</li>`).join('')}</ul>`).join('')}
    ${m.projects.map(p => `<h4 style="margin:16px 0 4px;font-size:13.5px">${esc(p.name)} <span class="muted" style="font-weight:400">${esc(p.stack)}</span></h4><ul style="margin:0;padding-left:18px;font-size:13px">${p.bullets.map(b => `<li>${esc(b.text)}</li>`).join('')}</ul>`).join('')}
    <h4 style="margin:16px 0 6px;font-size:13.5px">Skills</h4><div class="flex wrapf" style="gap:6px">${m.skills.map(s => `<span class="chip plain">${esc(s)}</span>`).join('')}</div>
    ${m.education.length ? `<h4 style="margin:16px 0 4px;font-size:13.5px">Education</h4>${m.education.map(e => `<div style="font-size:13px">${esc(e.degree)}, ${esc(e.school)} <span class="muted">${esc(e.dates)}</span></div>`).join('')}` : ''}
    <div class="muted" style="font:11px var(--mono);margin-top:16px;word-break:break-all">master sha256 ${esc(saved.hash)}</div>
  </div></div>`;
}
function masterEditor(draft) {
  ed = toEditable(draft.master);
  // The source-check banner is redrawn on its own, so editing a field never replaces the button being clicked.
  const drawProbs = () => {
    let probs = [];
    try { probs = draft.text ? checkMasterSource(fromEditable(ed), draft.text) : []; } catch { /* an invalid master is reported on confirm */ }
    $('#mprobs').innerHTML = probs.length ? `<div class="banner warn" style="align-items:flex-start">${icon('alert')}<div class="grow"><b>${probs.length} item${probs.length > 1 ? 's are' : ' is'} not in your uploaded text.</b> Claude may have added ${probs.length > 1 ? 'them' : 'it'}. Remove ${probs.length > 1 ? 'them' : 'it'} unless true.<ul style="margin:6px 0 0;padding-left:18px">${probs.slice(0, 12).map(p => `<li>${esc(place(p.where))}: ${esc(p.rule)}${p.detail ? ' (' + esc(p.detail) + ')' : ''}</li>`).join('')}</ul></div></div>`
      : draft.text ? `<div class="banner info">${icon('check')}<div class="grow">Every number and tool here appears in your uploaded text.</div></div>` : '';
  };
  const draw = () => {
    const inp = (path, label, val, wide) => `<div ${wide ? 'style="grid-column:1/-1"' : ''}><label class="f">${label}<input data-k="${path}" value="${esc(val)}" style="margin-top:6px;font-weight:400"></label></div>`;
    const entry = (kind, e, i) => `<div class="card pad" style="margin-top:12px;box-shadow:none"><div class="flex"><b class="grow" style="font-size:13px">${kind === 'experience' ? 'Role' : 'Project'} ${i + 1}</b><button class="btn sm ghost" data-del="${kind}.${i}">${icon('trash')}Remove</button></div>
      <div class="row2">${kind === 'experience' ? inp(`experience.${i}.title`, 'Title', e.title) + inp(`experience.${i}.company`, 'Company', e.company) + inp(`experience.${i}.dates`, 'Dates', e.dates) + inp(`experience.${i}.location`, 'Location', e.location)
        : inp(`projects.${i}.name`, 'Name', e.name) + inp(`projects.${i}.stack`, 'Stack', e.stack)}</div>
      <label class="f">Bullets, one per line<textarea data-k="${kind}.${i}.bullets" rows="${Math.max(3, e.bullets.split('\n').length + 1)}" style="margin-top:6px;font-weight:400">${esc(e.bullets)}</textarea></label></div>`;
    view.innerHTML = `<div class="fade"><div class="head"><div><h1>Check your master resume</h1><p class="lead">${draft.edit ? 'Edit your confirmed master.' : `This is what Claude read${draft.fileName ? ' from ' + esc(draft.fileName) : ''}.`} Fix anything wrong, then confirm. Proxa will only ever use these facts.</p></div>
      <div class="flex"><button class="btn ghost" id="e-cancel">Cancel</button><button class="btn pri" id="e-ok">${icon('check')}Confirm master</button></div></div>
    <div id="mprobs"></div>
    <div class="card"><div class="card-h"><h3>Contact and summary</h3></div><div class="card-b" style="padding-top:0"><div class="row2">${inp('name', 'Name', ed.name)}${inp('email', 'Email', ed.email)}${inp('phone', 'Phone', ed.phone)}${inp('location', 'Location', ed.location)}${inp('links', 'Links', ed.links, true)}</div>
      <label class="f">Summary<textarea data-k="summary" rows="2" style="margin-top:6px;font-weight:400">${esc(ed.summary)}</textarea></label>
      <label class="f">Skills, comma separated<textarea data-k="skills" rows="2" style="margin-top:6px;font-weight:400">${esc(ed.skills)}</textarea></label></div></div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Experience</h3><button class="btn sm" data-add="experience">${icon('plus')}Add role</button></div><div class="card-b" style="padding-top:0">${ed.experience.map((e, i) => entry('experience', e, i)).join('')}</div></div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Projects</h3><button class="btn sm" data-add="projects">${icon('plus')}Add project</button></div><div class="card-b" style="padding-top:0">${ed.projects.map((e, i) => entry('projects', e, i)).join('') || '<p class="muted" style="font-size:13px;margin-top:8px">None.</p>'}</div></div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Education</h3><button class="btn sm" data-add="education">${icon('plus')}Add</button></div><div class="card-b" style="padding-top:0">${ed.education.map((e, i) => `<div class="row2" style="grid-template-columns:1fr 1fr 160px auto;align-items:end">${inp(`education.${i}.degree`, 'Degree', e.degree)}${inp(`education.${i}.school`, 'School', e.school)}${inp(`education.${i}.dates`, 'Dates', e.dates)}<button class="btn ghost icon" data-del="education.${i}" aria-label="Remove">${icon('trash')}</button></div>`).join('') || '<p class="muted" style="font-size:13px;margin-top:8px">None.</p>'}</div></div>
    </div>`;
    const redraw = () => { const y = scrollY; draw(); scrollTo(0, y); };
    $$('[data-k]').forEach(el => { el.oninput = () => setPath(ed, el.dataset.k, el.value); el.onchange = drawProbs; });
    $$('[data-add]').forEach(b => b.onclick = () => { const k = b.dataset.add; ed[k].push(k === 'experience' ? { company: '', title: '', dates: '', location: '', bullets: '' } : k === 'projects' ? { name: '', stack: '', bullets: '' } : { school: '', degree: '', dates: '' }); redraw(); });
    $$('[data-del]').forEach(b => b.onclick = () => { const [k, i] = b.dataset.del.split('.'); ed[k].splice(Number(i), 1); redraw(); });
    drawProbs();
    $('#e-cancel').onclick = async () => { await db.kvSet('draft', null); master(); };
    $('#e-ok').onclick = async () => {
      try {
        const m = fromEditable(ed), old = await db.kvGet('master'), hash = await sha256(canonical(m));
        await db.kvSet('master', { master: m, text: draft.text, fileName: draft.fileName, confirmedAt: Date.now(), hash });
        await db.kvSet('draft', null);
        if (old?.hash !== hash) await unstage({ all: true });
        syncExt();
        toast(old && old.hash !== hash ? 'Master confirmed. Approvals made with the old master no longer count.' : 'Master confirmed');
        master();
      } catch (e) { toast(e.message, 'err'); }
    };
  };
  draw();
}

/* ---------------- application profile (C7a) ---------------- */
// Answers an application asks that a resume cannot hold. Stored in this browser only; sent to the extension with each
// Autofill handoff. Self-identification defaults to declining; nothing here is ever guessed.
const YN = [['', 'Not set'], ['yes', 'Yes'], ['no', 'No']];
const SELF = [['decline', 'Decline to answer'], ['yes', 'Yes'], ['no', 'No']];
const PROFILE_QS = [
  ['Work eligibility', 'Asked on most US applications.', [
    ['authorized', 'Are you legally authorized to work in the country of the job?', YN],
    ['sponsorship', 'Will you now or in the future need visa sponsorship?', YN],
    ['relocate', 'Are you willing to relocate?', YN]]],
  ['Availability and pay', 'Typed into the form as you write them here.', [
    ['availableDate', 'Earliest start date', 'e.g. January 2027'],
    ['salary', 'Salary expectation', 'e.g. $120,000']]],
  ['Voluntary self-identification', 'Each one stays "Decline to answer" until you change it.', [
    ['gender', 'Gender', [['decline', 'Decline to answer'], ['Female', 'Female'], ['Male', 'Male'], ['Non-binary', 'Non-binary']]],
    ['race', 'Race or ethnicity', [['decline', 'Decline to answer'], ...['American Indian or Alaska Native', 'Asian', 'Black or African American', 'Native Hawaiian or Other Pacific Islander', 'White', 'Two or More Races'].map(x => [x, x])]],
    ['hispanic', 'Hispanic or Latino', SELF],
    ['veteran', 'Protected veteran', SELF],
    ['disability', 'Disability', SELF]]],
];
const monthYear = s => s?.year ? (s.month ? `${String(s.month).padStart(2, '0')}/${s.year}` : String(s.year)) : '';
async function profile() {
  const answers = await db.kvGet('answers', {}), m = await getMaster();
  const field = ([k, label, how]) => Array.isArray(how)
    ? `<label class="f" for="p-${k}">${esc(label)}</label><select id="p-${k}" data-pk="${k}">${how.map(([v, t]) => `<option value="${esc(v)}" ${(answers[k] ?? (how === YN ? '' : DECLINE)) === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
    : `<label class="f" for="p-${k}">${esc(label)}</label><input id="p-${k}" data-pk="${k}" value="${esc(answers[k] || '')}" placeholder="${esc(how)}" maxlength="200" autocomplete="off">`;
  const p = m ? profileFields(m, answers) : null;
  const dates = e => e.start.year ? `${monthYear(e.start)} to ${e.current ? 'present' : monthYear(e.end) || '?'}` : `<span class="pf-warn">"${esc(e.dates || 'no dates')}" is kept as written; date fields are left for you</span>`;
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Application profile</h1><p class="lead">The questions an application asks that a resume cannot answer. Autofill uses them only when you click Fill in the extension, and you still press Submit.</p></div></div>
  <div class="grid-2"><div style="display:flex;flex-direction:column;gap:16px">
    ${PROFILE_QS.map(([h, hint, qs]) => `<div class="card"><div class="card-h"><h3>${esc(h)}</h3></div><div class="card-b" style="padding-top:0">${qs.map(field).join('')}<div class="hint">${esc(hint)}</div></div></div>`).join('')}
  </div><div style="display:flex;flex-direction:column;gap:16px">
    <div class="card"><div class="card-h"><h3>From your master resume</h3><a class="btn sm" href="#/master">${icon('file')}Master resume</a></div><div class="card-b">
      ${p ? `<p class="t2" style="font-size:13px">${esc([p.fullName, p.email, p.phone, p.location, p.linkedin, p.github, p.website].filter(Boolean).join(' | '))}</p>
      ${[...p.experience.map(e => [e.title, e.company, e]), ...p.education.map(e => [e.degree, e.school, e])].map(([a, b, e]) => `<div class="pf-row"><b>${esc(a)}, ${esc(b)}</b><span>${dates(e)}</span></div>`).join('')}
      <div class="hint">Autofill fills the experience and education sections a form already shows, in this order. It never adds a section.</div>`
      : '<p class="t2" style="font-size:13px">Confirm your master resume first. Your name, history and dates come only from it.</p>'}
    </div></div>
    <div class="card"><div class="card-h"><h3>How it is used</h3></div><div class="card-b"><p class="t2" style="font-size:13px">Saved in this browser only, and sent to the Proxa extension with each resume you send to Autofill. On a form, Proxa picks an option only when exactly one matches your answer; otherwise it leaves the question for you. It never ticks a checkbox. Changes apply to the next resume you send.</p></div></div>
  </div></div></div>`;
  // One copy for the page, written whole on each change, so two quick edits cannot overwrite each other.
  const current = { ...answers };
  $$('[data-pk]').forEach(el => el.onchange = async () => {
    current[el.dataset.pk] = el.value.trim().slice(0, 200);
    await db.kvSet('answers', { ...current }); toast('Saved');
  });
}

/* ---------------- settings ---------------- */
async function settings() {
  const s = await db.getSettings(), c = await refreshConn(), u = auth.current();
  const extLine = !c.extension ? 'Extension not found' : `Extension found, ${c.provider === 'api-key' ? 'API key' : 'Claude Code'} ${c.ready && !c.replay ? 'ready' : ''}`;
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Settings</h1><p class="lead">How Proxa reaches Claude, your writing rules and your data.</p></div></div>
  <div class="grid-2"><div style="display:flex;flex-direction:column;gap:16px">
    <div class="card"><div class="card-h"><h3>Model</h3></div><div class="card-b">
      <label class="acct" style="cursor:pointer"><input type="radio" name="prov" value="claude" ${s.provider === 'claude' ? 'checked' : ''} style="width:auto"><div class="grow"><b>Claude</b><span>Your own Claude Code plan through the Proxa extension and connector, or an API key kept in the extension.</span></div></label>
      <label class="acct" style="cursor:pointer;margin-top:8px"><input type="radio" name="prov" value="replay" ${s.provider === 'replay' ? 'checked' : ''} style="width:auto"><div class="grow"><b>Replay model</b><span>A seeded stand-in that copies your master lines without Claude. For trying the loop and the gate. Not real tailoring.</span></div></label>
      <label class="f" style="display:flex;gap:8px;align-items:center;font-weight:500;margin-top:12px"><input type="checkbox" id="s-fab" ${s.fabricate ? 'checked' : ''} style="width:auto">Replay adds one invented tool to its first answer, so you can watch the check catch it</label>
    </div></div>
    <div class="card"><div class="card-h"><h3>Claude connection</h3><button class="btn sm" id="s-chk">${icon('refresh')}Check</button></div><div class="card-b">
      <div class="flex"><span class="dot ${c.extension && c.ready && !c.replay ? 'ok' : c.extension ? 'warn' : 'bad'}"></span><div class="grow"><b style="font-size:13.5px">${esc(extLine)}</b>${c.plan ? `<div class="muted" style="font-size:12.5px">${esc(c.plan)} plan</div>` : ''}</div></div>
      <div class="steps" style="margin-top:10px">${[['Load the extension', 'chrome://extensions, turn on Developer mode, Load unpacked, choose the proxa-extension folder'], ['Install the connector', 'Run proxa-connector/install.ps1 (Windows) or install.sh (Mac), then restart Chrome'], ['Sign in', 'Click the Proxa icon in Chrome and sign in to Claude Code']].map(([t, d], i) => `<div class="step"><span class="n">${i + 1}</span><div><b>${t}</b><span>${d}</span></div></div>`).join('')}</div>
    </div></div>
  </div><div style="display:flex;flex-direction:column;gap:16px">
    <div class="card"><div class="card-h"><h3>Writing rules</h3></div><div class="card-b" style="padding-top:0"><label class="f" for="s-ban">Words a resume must never use</label><textarea id="s-ban" rows="2">${esc(s.bannedWords)}</textarea><div class="hint">The truthfulness check also refuses dashes and anything not in your master resume.</div></div></div>
    <div class="card"><div class="card-h"><h3>Account and data</h3></div><div class="card-b">
      <p class="t2" style="font-size:13px">Signed in as <b>${esc(u.name)}</b>${u.demo ? ' (demo)' : ` with Google (${esc(u.email)})`}. Everything Proxa keeps is in this browser only: your master resume and its text, jobs, decisions and run logs.</p>
      <div class="flex wrapf" style="margin-top:12px"><button class="btn" id="s-seen">${icon('refresh')}Forget seen jobs</button><button class="btn" id="s-theme">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}Theme</button><button class="btn" id="s-out">${icon('logout')}Sign out</button></div>
      <button class="btn block" id="s-wipe" style="margin-top:12px;color:var(--bad)">${icon('trash')}Delete all my data</button>
    </div></div>
  </div></div></div>`;
  const save = async patch => { await db.kvSet('settings', { ...(await db.getSettings()), ...patch }); await refreshConn(); renderTop(); };
  $$('[name=prov]').forEach(r => r.onchange = () => save({ provider: r.value }).then(() => toast(r.value === 'replay' ? 'Replay model on' : 'Using Claude')));
  $('#s-fab').onchange = e => save({ fabricate: e.target.checked });
  $('#s-ban').onchange = e => save({ bannedWords: e.target.value }).then(() => { syncExt(); toast('Saved'); });
  $('#s-chk').onclick = () => settings();
  $('#s-theme').onclick = () => { toggleTheme(); settings(); };
  $('#s-seen').onclick = async () => { await db.kvSet('seen', []); toast('The next run can tailor jobs it has seen before'); };
  $('#s-out').onclick = signOut;
  $('#s-wipe').onclick = async () => { if (!confirm('Delete your master resume, jobs, decisions and run logs from this browser? This cannot be undone.')) return; await db.wipeAll(); await unstage({ all: true }); await forgetExt(); auth.signOut(); toast('All your data was deleted'); showAuth(); };
}

/* ---------------- sign in ---------------- */
function loadGis() {
  return new Promise((res, rej) => {
    if (globalThis.google?.accounts?.id) return res();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error('Could not load Google sign-in. Check your connection, or use the demo account.'));
    document.head.append(s);
  });
}
async function seedDemo() {
  if (await db.kvGet('master')) return;
  const m = normalizeMaster(DEMO_MASTER);
  await db.kvSet('master', { master: m, text: DEMO_RESUME_TEXT, fileName: 'sample resume', confirmedAt: Date.now(), hash: await sha256(canonical(m)) });
  await db.kvSet('settings', { ...(await db.getSettings()), provider: 'replay' });
}
function showAuth() {
  $('.menu')?.remove(); $('.app').hidden = true; const box = $('#auth'); box.hidden = false; document.title = 'Sign in · Proxa';
  box.innerHTML = `<div class="auth">
  <aside class="auth-art"><a class="brand" href="../" aria-label="Proxa home">${lockup()}</a>${symbol('big')}
    <h2>A resume for every job. Built only from yours.</h2>
    <ul><li>${icon('check')}Upload your resume once. It becomes your master</li><li>${icon('check')}Proxa finds jobs that match your criteria and tailors a resume for each</li><li>${icon('check')}Every line is checked against your master. You approve each one</li></ul>
    <div class="foot">${icon('lock')}There is no Proxa server. Your data stays in this browser.</div></aside>
  <div class="auth-main"><div class="auth-card fade">
    <a class="brand m-brand" href="../" aria-label="Proxa home">${lockup()}</a>
    <h1>Sign in to Proxa</h1><p class="sub">Use your Google account, or look around with the demo account.</p>
    <div id="g-btn" style="min-height:44px;display:flex;justify-content:center"></div>
    <div class="err" id="a-err" role="alert"></div>
    <div class="or">or</div>
    <button class="btn block" id="a-demo">${icon('demo')}Try the demo account</button>
    <p class="hint" style="margin-top:10px;text-align:center">The demo uses a fictional resume and the Replay model, so it works without Claude.</p>
    <p class="hint" style="margin-top:22px">Google tells Proxa your name, email and picture, and nothing else. Proxa keeps them in this browser to know whose data to open.</p>
  </div></div></div>`;
  const err = m => { const e = $('#a-err'); e.textContent = m; e.classList.toggle('on', !!m); };
  $('#a-demo').onclick = async () => { auth.demoLogin(); location.hash = '#/home'; await enterApp(); toast('Signed in to the demo account'); };
  if (!GOOGLE_CLIENT_ID) { $('#g-btn').innerHTML = `<div class="banner warn" style="margin:0;width:100%">${icon('alert')}<div class="grow">Google sign-in is not set up in this copy. Add a client ID in js/config.js (see README), or use the demo account.</div></div>`; return; }
  loadGis().then(() => {
    google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, auto_select: false, callback: async r => {
      try { const u = auth.signInWithGoogle(r.credential, GOOGLE_CLIENT_ID); location.hash = '#/home'; await enterApp(); toast(`Signed in as ${u.name}`); }
      catch (e) { err(e.message); }
    } });
    google.accounts.id.renderButton($('#g-btn'), { theme: document.documentElement.dataset.theme === 'dark' ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: 320 });
  }).catch(e => err(e.message));
}

/* ---------------- shell ---------------- */
function renderMe() {
  const u = auth.current(); if (!u) return;
  // A Google account shows its own photo; the demo account has none, so it shows a person icon, never initials.
  const av = $('#me-av'), pic = safeUrl(u.picture || '');
  av.innerHTML = pic ? `<img src="${esc(pic)}" alt="" referrerpolicy="no-referrer">` : icon('user');
  $('#me-name').textContent = u.name; $('#me-email').textContent = u.demo ? 'Demo account' : u.email;
}
function openMenu() {
  if ($('.menu')) return $('.menu').remove();
  const u = auth.current(), r = $('#me').getBoundingClientRect(), dark = document.documentElement.dataset.theme === 'dark';
  const m = document.createElement('div'); m.className = 'menu';
  m.style.left = r.left + 'px'; m.style.bottom = (innerHeight - r.top + 6) + 'px'; m.style.width = Math.max(230, r.width) + 'px';
  m.innerHTML = `<div class="mh"><b>${esc(u.name)}</b><span>${esc(u.demo ? 'Demo account' : u.email)}</span></div>
    <a href="#/settings">${icon('sliders')}Settings</a><button data-a="theme">${icon(dark ? 'sun' : 'moon')}${dark ? 'Light' : 'Dark'} mode</button>
    <div class="sep" style="margin:4px 0"></div><button data-a="out" class="danger">${icon('logout')}Sign out</button>`;
  document.body.append(m);
  m.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (e.target.closest('a')) return m.remove();
    if (a === 'theme') { toggleTheme(); m.remove(); }
    if (a === 'out') signOut();
  };
  setTimeout(() => document.addEventListener('mousedown', function h(e) { if (!m.contains(e.target) && !e.target.closest('#me')) { m.remove(); document.removeEventListener('mousedown', h); } }), 0);
}
hydrateIcons(document.querySelector('.side'));
hydrateIcons(document.querySelector('.mtop'));
$('#me').onclick = openMenu;
function renderTop() {
  const u = auth.current(), el = $('#demobar'), msgs = [];
  if (u?.demo) msgs.push('<b>Demo account.</b> A fictional master resume; the jobs are real public postings.');
  if (conn.replay) msgs.push('<b>Replay model is on.</b> Resumes are written by a seeded stand-in, not Claude.');
  el.innerHTML = msgs.length ? `<div class="demo-bar">${icon(conn.replay ? 'alert' : 'info')}<div class="grow">${msgs.join(' ')}</div>${u?.demo ? `<button class="btn sm" id="d-reset">${icon('refresh')}Reset demo</button>` : ''}${conn.replay ? '<a class="btn sm" href="#/settings">Settings</a>' : ''}</div>` : '';
  $('#d-reset') && ($('#d-reset').onclick = async () => { if (run?.running) return toast('Wait for the run to finish', 'err'); await db.wipeAll(); await unstage({ all: true }); await seedDemo(); run = null; await refreshConn(); syncExt(); counts(); route(); toast('Demo reset'); });
}
async function enterApp() {
  const u = auth.current(); if (!u) return showAuth();
  db.useUser(u.id);
  if (u.demo) await seedDemo();
  $('#auth').hidden = true; $('#auth').innerHTML = ''; $('.app').hidden = false; document.title = 'Proxa';
  // Draw first: finding out that no extension is installed takes up to a second.
  conn = { ...conn, replay: (await db.getSettings()).provider === 'replay' }; conn.ready ||= conn.replay;
  renderMe(); counts(); route();
  refreshConn().then(async () => { renderTop(); syncExt(); const moved = await takeMarks(); if (/^#\/home|^#?$/.test(location.hash) || (moved && /^#\/tracker/.test(location.hash))) route(); }).catch(() => {});
}
async function route() {
  const u = auth.current(); if (!u) return showAuth();
  if ($('.app').hidden) return enterApp();
  $('.menu')?.remove(); renderTop();
  const [, page, arg] = (location.hash.slice(1).split('?')[0] || '/home').split('/');
  $$('.nav[data-n]').forEach(a => a.classList.toggle('on', a.dataset.n === (page === 'job' ? 'jobs' : page || 'home')));
  window.scrollTo(0, 0);
  if (page === 'job') return jobPage(decodeURIComponent(arg || ''));
  ({ home, feed, jobs, run: runPage, master, profile, settings, inbox, tracker }[page] || home)();
}
window.addEventListener('hashchange', route);
// Test hook: #/...?demo=1 signs in as the demo user.
if (/demo=1/.test(location.hash) && !auth.current()?.demo) { auth.signOut(); auth.demoLogin(); }
auth.current() ? enterApp() : showAuth();
