import * as db from './db.js';
import * as bridge from './bridge.js';
import { connection, fetchJobPage } from './claude.js';
import { run as runPipeline, printable } from './pipeline.js';
import { icon } from './icons.js';
import { loadDemo } from './demo.js';
import * as auth from './auth.js';
import { DEFAULTS as FIND_DEFAULTS, searchBoards, greenhouseDetail, screen as screenJob, makeOpts, dedupeKey } from './finder.js';

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const STATUSES = ['Queued', 'Resume ready', 'Approved', 'Applied', 'Interview', 'Offer', 'Rejected', 'Skipped'];
const COLUMNS = [['Queued', ['Queued']], ['Resume ready', ['Resume ready']], ['Approved', ['Approved']], ['Applied', ['Applied']], ['Interview', ['Interview', 'Offer']], ['Closed', ['Rejected', 'Skipped']]];
const cls = s => 'c-' + String(s).toLowerCase().split(' ')[0];
const chip = s => `<span class="chip ${cls(s)}">${esc(s)}</span>`;
const scorePill = n => n == null ? '' : `<span class="score-pill ${n >= 85 ? 'sp-hi' : n >= 70 ? 'sp-mid' : 'sp-lo'}">${esc(n)}</span>`;
const hue = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const logoSq = name => `<div class="logo-sq" style="background:hsl(${hue(name)} 45% 46%)">${esc(String(name || '?').trim().slice(0, 1).toUpperCase())}</div>`;
const ago = t => { const d = (Date.now() - t) / 1000; return d < 60 ? 'just now' : d < 3600 ? `${Math.floor(d / 60)}m ago` : d < 86400 ? `${Math.floor(d / 3600)}h ago` : d < 604800 ? `${Math.floor(d / 86400)}d ago` : new Date(t).toLocaleDateString(); };
function toast(msg, kind = '') {
  let box = $('.toasts'); if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.append(box); }
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `${icon(kind === 'err' ? 'alert' : 'check')}<span>${esc(msg)}</span>`; box.append(t); setTimeout(() => t.remove(), 3200);
}
function modal(title, body, foot) {
  const s = document.createElement('div'); s.className = 'scrim';
  s.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="modal-h"><h2>${esc(title)}</h2><button class="btn ghost icon" data-x aria-label="Close">${icon('x')}</button></div><div class="modal-b">${body}</div>${foot ? `<div class="modal-f">${foot}</div>` : ''}</div>`;
  const close = () => { s.remove(); document.removeEventListener('keydown', k); };
  const k = e => e.key === 'Escape' && close();
  s.addEventListener('mousedown', e => e.target === s && close()); $('[data-x]', s).onclick = close; document.addEventListener('keydown', k);
  document.body.append(s); $('input,textarea', s)?.focus(); return { el: s, close };
}

/* ---------------- theme ---------------- */
const setTheme = t => { document.documentElement.dataset.theme = t; localStorage.setItem('proxa-theme', t); const b = $('#theme'); if (b) b.innerHTML = icon(t === 'dark' ? 'sun' : 'moon'); };
setTheme(localStorage.getItem('proxa-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
const toggleTheme = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
const initials = n => String(n || '?').trim().split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
const avatar = (n, sz) => `<span class="av" style="background:hsl(${hue(n)} 45% 46%)${sz ? `;width:${sz}px;height:${sz}px;font-size:${Math.round(sz / 3)}px` : ''}">${esc(initials(n))}</span>`;

/* ---------------- connection ---------------- */
let conn = { extension: false };
async function refreshConn() {
  conn = await connection();
  const ready = conn.extensionKey || conn.localKey;
  const label = conn.extensionKey ? (conn.provider === 'claude-code' ? 'Claude plan' : 'Claude API key') : conn.localKey ? 'API key (browser)' : conn.extension ? 'Not signed in' : 'Not connected';
  const sub = conn.extensionKey && conn.provider === 'claude-code' ? (conn.plan ? `${conn.plan} plan` : 'Connected') : ready ? 'Connected' : conn.extension ? 'Sign in from the extension' : 'Install the extension';
  $('#conn').innerHTML = `<span class="dot ${ready ? 'ok' : conn.extension ? 'warn' : 'bad'}"></span><div class="grow"><b>${esc(label)}</b><span>${esc(sub)}</span></div>`;
  return conn;
}
async function counts() {
  const jobs = await db.jobsAll();
  $('#cnt-jobs').textContent = jobs.length || '';
  $('#cnt-ready').textContent = jobs.filter(j => j.status === 'Resume ready').length || '';
  return jobs;
}

/* ---------------- add job ---------------- */
function addJob() {
  const m = modal('Add a job', `
    <p class="t2" style="margin:2px 0 6px">Paste a link and Proxa reads it in a background tab, or paste the description yourself.</p>
    <label class="f">Job link</label>
    <div class="flex"><input id="u" placeholder="https://boards.greenhouse.io/..." class="grow"><button class="btn" id="fetch">${icon('globe')}Read page</button></div>
    <div class="hint" id="fh">${conn.extension ? 'Opens the page in the background, reads it and closes the tab.' : 'Reading links needs the Proxa extension. You can still paste the description.'}</div>
    <div class="row2"><div><label class="f">Company</label><input id="c" placeholder="Globex"></div><div><label class="f">Role</label><input id="t" placeholder="Backend Engineer"></div></div>
    <label class="f">Job description</label><textarea id="d" style="min-height:180px" placeholder="Paste the full job description"></textarea>
    <label class="flex" style="margin-top:14px;font-size:13px;gap:8px;cursor:pointer"><input type="checkbox" id="now" style="width:auto" checked> Create the resume right away</label>`,
    `<button class="btn ghost" data-cancel>Cancel</button><button class="btn pri" id="save">${icon('plus')}Add job</button>`);
  const r = m.el;
  $('[data-cancel]', r).onclick = m.close;
  $('#fetch', r).onclick = async () => {
    const url = $('#u', r).value.trim(); if (!url) return toast('Paste a link first', 'err');
    const b = $('#fetch', r); b.disabled = true; b.innerHTML = '<span class="spin"></span>Reading';
    try {
      const p = await fetchJobPage(url); $('#d', r).value = p.text;
      if (!$('#t', r).value && p.title) $('#t', r).value = p.title.split(/[|\-–]| at /)[0].trim();
      if (!$('#c', r).value) { try { const h = new URL(url).hostname.replace(/^www\.|^jobs\.|^careers\./, ''); const seg = new URL(url).pathname.split('/').filter(Boolean)[0]; $('#c', r).value = (/greenhouse|lever|ashby|workday|myworkdayjobs/.test(h) && seg ? seg : h.split('.')[0]).replace(/[-_]/g, ' ').replace(/\b\w/g, x => x.toUpperCase()); } catch {} }
      toast('Job page read');
    } catch (e) { toast(e.message, 'err'); }
    finally { b.disabled = false; b.innerHTML = `${icon('globe')}Read page`; }
  };
  $('#save', r).onclick = async () => {
    const job = { id: uid(), company: $('#c', r).value.trim() || 'Unknown company', title: $('#t', r).value.trim() || 'Untitled role', url: $('#u', r).value.trim(), jd: $('#d', r).value.trim(), status: 'Queued', added: Date.now() };
    if (job.jd.length < 40) return toast('Add the job description first', 'err');
    await db.jobPut(job); m.close(); counts();
    location.hash = '#/job/' + job.id + ($('#now', r).checked ? '?run=1' : '');
  };
}

/* ---------------- pages ---------------- */
async function home() {
  const jobs = await counts(); const p = await db.getProfile(); const c = conn;
  const n = s => jobs.filter(j => s.includes(j.status)).length;
  const setup = [
    { done: !!(c.extensionKey || c.localKey), t: 'Connect Claude', s: 'Sign in with your Claude plan from the extension', go: '#/settings' },
    { done: !!(p.name && p.experience), t: 'Fill in your profile', s: 'Your experience is the only source Proxa writes from', go: '#/profile' },
    { done: jobs.length > 0, t: 'Add your first job', s: 'Paste a link or a description', go: 'add' },
    { done: jobs.some(j => j.result), t: 'Create a resume', s: 'Write, critique, edit and check in about 30 seconds', go: jobs[0] ? '#/job/' + jobs[0].id : 'add' },
  ];
  const doneN = setup.filter(x => x.done).length;
  const hr = new Date().getHours();
  view.innerHTML = `<div class="fade">
  <div class="head"><div><h1>Good ${hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : 'evening'}${p.name ? ', ' + esc(p.name.split(' ')[0]) : ''}</h1><p class="lead">${n(['Resume ready']) ? `${n(['Resume ready'])} resume${n(['Resume ready']) > 1 ? 's' : ''} waiting for your review.` : 'Here is where your search stands.'}</p></div>
  <button class="btn pri" data-add>${icon('plus')}Add job</button></div>
  <div class="stats">
    ${[['Queued', 'Queued', 'layers', 'var(--subtle)', 'var(--text-2)'], ['To review', 'Resume ready', 'file', 'var(--wait-bg)', 'var(--wait)'], ['Applied', 'Applied', 'send', 'var(--accent-bg)', 'var(--accent-ink)'], ['Interviews', 'Interview,Offer', 'award', 'var(--violet-bg)', 'var(--violet)']]
      .map(([k, s, ic, bg, fg]) => `<a class="card stat" href="#/jobs" style="color:inherit;text-decoration:none"><div class="k"><span class="ib" style="background:${bg};color:${fg}">${icon(ic)}</span>${k}</div><div class="v">${n(s.split(','))}</div></a>`).join('')}
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-h"><h3>Recent jobs</h3><a href="#/jobs" class="btn ghost sm">View all ${icon('right')}</a></div>
      <div style="margin-top:10px">${jobs.length ? jobs.slice(0, 6).map(j => `<a class="jrow" href="#/job/${j.id}">${logoSq(j.company)}<div class="grow"><b>${esc(j.title)}</b><span class="s">${esc(j.company)} · ${ago(j.added)}</span></div>${scorePill(j.result?.critique?.score)}${chip(j.status)}</a>`).join('')
        : `<div class="empty" style="padding:36px 20px"><div class="art">${icon('briefcase')}</div><h3>No jobs yet</h3><p>Add a job link and Proxa writes a tailored, scored resume for it.</p><button class="btn pri" data-add>${icon('plus')}Add your first job</button></div>`}</div></div>
    <div class="card"><div class="card-h"><h3>${doneN === setup.length ? 'You are all set' : 'Get set up'}</h3><span class="muted" style="font-size:12.5px">${doneN} of ${setup.length}</span></div>
      <div class="card-b"><div class="progress" style="margin-bottom:6px"><i style="width:${doneN / setup.length * 100}%"></i></div>
      ${setup.map(x => `<div class="check"><span class="tick ${x.done ? 'done' : ''}">${icon('check')}</span><div class="grow"><b>${x.t}</b><span>${x.s}</span></div>${x.done ? '' : `<a class="btn sm" ${x.go === 'add' ? 'data-add href="javascript:void 0"' : `href="${x.go}"`}>Start</a>`}</div>`).join('')}</div></div>
  </div></div>`;
  $$('[data-add]').forEach(b => b.onclick = e => { e.preventDefault(); addJob(); });
}

let jobsMode = localStorage.getItem('proxa-jobs-mode') || 'board', jobsQ = '';
async function jobs() {
  const all = await counts();
  const q = jobsQ.toLowerCase(); const list = all.filter(j => !q || `${j.company} ${j.title}`.toLowerCase().includes(q));
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Jobs</h1><p class="lead">${all.length} job${all.length === 1 ? '' : 's'} tracked. Drag cards to change their stage.</p></div><button class="btn pri" id="add">${icon('plus')}Add job</button></div>
  <div class="toolbar"><div class="search">${icon('search')}<input id="q" placeholder="Search company or role" value="${esc(jobsQ)}"></div><div class="grow"></div>
  <div class="seg"><button data-m="board" class="${jobsMode === 'board' ? 'on' : ''}">${icon('board')}Board</button><button data-m="list" class="${jobsMode === 'list' ? 'on' : ''}">${icon('list')}List</button></div></div>
  <div id="jobs-body"></div></div>`;
  const body = $('#jobs-body');
  if (!all.length) body.innerHTML = `<div class="card empty"><div class="art">${icon('briefcase')}</div><h3>Your pipeline is empty</h3><p>Add a job link or paste a description. Proxa writes the resume, scores it and checks it against your rules.</p><button class="btn pri" id="add2">${icon('plus')}Add job</button></div>`;
  else if (jobsMode === 'board') {
    body.innerHTML = `<div class="board">${COLUMNS.map(([name, sts]) => { const js = list.filter(j => sts.includes(j.status)); return `<div class="col" data-col="${sts[0]}"><div class="col-h">${chip(name)}<span class="n">${js.length}</span></div>
      ${js.map(j => `<div class="jc" draggable="true" data-id="${j.id}"><div class="t">${esc(j.title)}</div><div class="c">${esc(j.company)}</div><div class="m"><span>${ago(j.added)}</span>${scorePill(j.result?.critique?.score)}</div></div>`).join('')}</div>`; }).join('')}</div>`;
    $$('.jc').forEach(c => { c.onclick = () => location.hash = '#/job/' + c.dataset.id; c.ondragstart = e => { e.dataTransfer.setData('text/plain', c.dataset.id); c.classList.add('dragging'); }; c.ondragend = () => c.classList.remove('dragging'); });
    $$('.col').forEach(col => {
      col.ondragover = e => { e.preventDefault(); col.classList.add('drop'); }; col.ondragleave = () => col.classList.remove('drop');
      col.ondrop = async e => { e.preventDefault(); col.classList.remove('drop'); const j = await db.jobGet(e.dataTransfer.getData('text/plain')); if (j && j.status !== col.dataset.col) { j.status = col.dataset.col; await db.jobPut(j); toast(`Moved to ${j.status}`); jobs(); } };
    });
  } else {
    body.innerHTML = `<div class="card" style="overflow:hidden"><table class="tbl"><thead><tr><th>Role</th><th>Stage</th><th>Score</th><th>Checks</th><th>Added</th></tr></thead><tbody>
    ${list.map(j => { const ck = j.result?.checks; const pass = ck ? ck.filter(c => c.ok).length : null; return `<tr data-id="${j.id}"><td><div class="flex">${logoSq(j.company)}<div><b style="display:block">${esc(j.title)}</b><span class="muted" style="font-size:12.5px">${esc(j.company)}</span></div></div></td><td>${chip(j.status)}</td><td>${scorePill(j.result?.critique?.score) || '<span class="muted">-</span>'}</td><td>${ck ? `<span class="${pass === ck.length ? '' : 'muted'}" style="color:${pass === ck.length ? 'var(--good)' : 'var(--bad)'};font-weight:600">${pass}/${ck.length}</span>` : '<span class="muted">-</span>'}</td><td class="muted">${ago(j.added)}</td></tr>`; }).join('')}
    </tbody></table></div>`;
    $$('tbody tr').forEach(r => r.onclick = () => location.hash = '#/job/' + r.dataset.id);
  }
  $('#add').onclick = addJob; $('#add2') && ($('#add2').onclick = addJob);
  $$('.seg button').forEach(b => b.onclick = () => { jobsMode = b.dataset.m; localStorage.setItem('proxa-jobs-mode', jobsMode); jobs(); });
  const qi = $('#q'); qi.oninput = () => { jobsQ = qi.value; clearTimeout(qi._t); qi._t = setTimeout(async () => { await jobs(); const n = $('#q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 180); };
}

const STEPS = [['Write', 'Tailor your experience to the role'], ['Critique', 'Score against the job, flag weak bullets'], ['Edit', 'Apply every fix, nothing invented'], ['Check', 'Dashes, banned words, bold count, headings']];
const ring = (score) => { const r = 54, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, Number(score) || 0)); const col = v >= 85 ? 'var(--good)' : v >= 70 ? 'var(--wait)' : 'var(--bad)';
  return `<div class="ring"><svg viewBox="0 0 132 132"><circle cx="66" cy="66" r="${r}" fill="none" stroke="var(--subtle)" stroke-width="10"/><circle cx="66" cy="66" r="${r}" fill="none" stroke="${col}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${c * v / 100} ${c}"/></svg><div class="v"><div><b>${esc(score)}</b><span>of 100</span></div></div></div>`; };

async function jobPage(id, opts = {}) {
  const job = await db.jobGet(id); if (!job) return (location.hash = '#/jobs');
  const r = job.result; let tab = 'resume';
  view.innerHTML = `<div class="fade">
  <a class="crumb" href="#/jobs">${icon('left')}Jobs</a>
  <div class="head"><div class="flex" style="gap:14px">${logoSq(job.company)}<div><h1>${esc(job.title)}</h1><p class="lead">${esc(job.company)}${job.url ? ` · <a href="${esc(job.url)}" target="_blank" rel="noopener noreferrer">View posting ${icon('external')}</a>` : ''}</p></div></div>
    <div class="flex wrapf"><select id="st" style="width:auto;height:36px">${STATUSES.map(s => `<option ${s === job.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
    ${r && job.status === 'Resume ready' ? `<button class="btn" id="approve">${icon('check')}Approve</button>` : ''}
    <button class="btn ${r ? '' : 'pri'}" id="go">${icon(r ? 'refresh' : 'sparkles')}${r ? 'Re-run' : 'Create resume'}</button>
    <button class="btn ghost icon" id="del" title="Delete">${icon('trash')}</button></div></div>
  <div id="banner"></div>
  <div class="detail">
    <div style="display:flex;flex-direction:column;gap:16px" id="leftcol"></div>
    <div><div class="tabs"><button data-t="resume" class="on">Resume</button><button data-t="jd">Job description</button>${r ? '<button data-t="fixes">Fixes applied</button>' : ''}</div><div id="tabbody"></div></div>
  </div></div>`;

  const left = $('#leftcol');
  const renderLeft = (res, active = -1, done = -1, logLines = []) => {
    if (active >= 0 || !res) {
      left.innerHTML = `<div class="card"><div class="card-h"><h3>Resume pipeline</h3>${active >= 0 ? '<span class="spin" style="color:var(--accent)"></span>' : ''}</div><div class="card-b"><div class="steps">
        ${STEPS.map(([t, s], i) => `<div class="step ${i <= done ? 'done' : i === active ? 'active' : ''}"><span class="n">${i <= done ? icon('check') : i + 1}</span><div><b>${t}</b><span>${s}</span></div></div>`).join('')}</div>
        ${logLines.length ? `<div class="sep"></div><div class="muted" style="font:12px/1.6 var(--mono)">${logLines.slice(-4).map(esc).join('<br>')}</div>` : ''}
        ${active < 0 ? `<div class="sep"></div><p class="t2" style="font-size:13px">Uses only facts from your profile. Takes about 30 seconds.</p>` : ''}</div></div>`;
      return;
    }
    const pass = res.checks.filter(c => c.ok).length;
    left.innerHTML = `
      <div class="card pad"><div class="flex" style="gap:18px">${ring(res.critique.score)}<div><h3 style="font-size:15px;margin-bottom:6px">Critique score</h3><p class="t2" style="font-size:13px">${esc(res.critique.summary || '')}</p></div></div>
        <div class="sep"></div>${(res.critique.table || []).map(t => `<div class="bar"><span>${esc(t.area)}</span><span class="n">${esc(t.score)}/${esc(t.max)}</span><span class="track"><i style="width:${Math.round(Number(t.score) / Math.max(1, Number(t.max)) * 100)}%;background:${Number(t.score) / Math.max(1, Number(t.max)) >= .9 ? 'var(--good)' : Number(t.score) / Math.max(1, Number(t.max)) >= .75 ? 'var(--wait)' : 'var(--bad)'}"></i></span></div>`).join('')}</div>
      <div class="card"><div class="card-h"><h3>Rule checks</h3><span class="chip ${pass === res.checks.length ? 'c-offer' : 'c-rejected'}">${pass}/${res.checks.length} passed</span></div><div class="card-b">
        ${res.checks.map(c => `<div class="rule"><span class="st ${c.ok ? 'ok' : 'no'}">${icon(c.ok ? 'check' : 'x')}</span><div class="grow">${esc(c.name)}${c.detail ? ` <span class="muted">(${esc(c.detail)})</span>` : ''}</div></div>`).join('')}</div></div>
      <div class="muted" style="font-size:12px;padding:0 4px">Built ${ago(res.built)}</div>`;
  };
  const renderTab = () => {
    $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const tb = $('#tabbody'), res = job.result;
    if (tab === 'jd') tb.innerHTML = `<div class="card pad"><div class="jd">${esc(job.jd)}</div></div>`;
    else if (tab === 'fixes') tb.innerHTML = `<div class="card pad"><ol class="fixes">${(res?.critique?.fixes || []).map(f => `<li>${esc(f)}</li>`).join('') || '<li>No fixes were needed.</li>'}</ol></div>`;
    else if (!res) tb.innerHTML = `<div class="card empty"><div class="art">${icon('file')}</div><h3>No resume yet</h3><p>Click Create resume. Proxa writes it from your profile, critiques it, applies the fixes and runs your rule checks.</p></div>`;
    else {
      tb.innerHTML = `<div class="flex" style="justify-content:flex-end;margin-bottom:10px"><button class="btn sm" id="copy">${icon('copy')}Copy HTML</button><button class="btn sm pri" id="pdf">${icon('download')}Download PDF</button></div>
        <div class="paper-wrap"><iframe class="paper" sandbox="allow-same-origin" title="Resume preview"></iframe></div>`;
      $('.paper').srcdoc = printable(res.html, `${job.company} resume`);
      $('#pdf').onclick = () => { const w = window.open(URL.createObjectURL(new Blob([printable(res.html, `${job.company} resume`).replace('</body>', '<script>onload=()=>setTimeout(()=>print(),200)<\/script></body>')], { type: 'text/html' }))); if (!w) toast('Allow pop-ups to download the PDF', 'err'); };
      $('#copy').onclick = () => navigator.clipboard.writeText(res.html).then(() => toast('Copied'));
    }
  };
  $$('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; renderTab(); });
  const banner = () => {
    const b = $('#banner'); const res = job.result;
    if (!conn.extensionKey && !conn.localKey) b.innerHTML = `<div class="banner warn">${icon('plug')}<div class="grow">Claude is not connected yet. Connect it to create resumes.</div><a class="btn sm" href="#/settings">Connect</a></div>`;
    else if (res && res.checks.some(c => !c.ok)) b.innerHTML = `<div class="banner bad">${icon('alert')}<div class="grow">Some rule checks still fail. Re-run, or adjust your rules in Profile.</div></div>`;
    else b.innerHTML = '';
  };
  renderLeft(r); renderTab(); banner();

  $('#st').onchange = async e => { job.status = e.target.value; await db.jobPut(job); counts(); toast(`Moved to ${job.status}`); };
  $('#approve') && ($('#approve').onclick = async () => { job.status = 'Approved'; await db.jobPut(job); counts(); toast('Approved'); jobPage(id); });
  $('#del').onclick = async () => { if (confirm('Delete this job and its resume?')) { await db.jobDel(job.id); counts(); location.hash = '#/jobs'; } };
  const go = async () => {
    const b = $('#go'); b.disabled = true; b.innerHTML = '<span class="spin"></span>Working';
    let active = 0, done = -1; const lines = [];
    renderLeft(null, 0, -1, lines);
    try {
      job.result = await runPipeline(job, await db.getProfile(), m => {
        lines.push(m); const s = m.match(/^(\d)\/4/);
        if (s) { active = Number(s[1]) - 1; done = active - 1; }
        renderLeft(null, active, done, lines);
      });
      if (job.status === 'Queued') job.status = 'Resume ready';
      await db.jobPut(job); counts(); toast(`Resume ready, score ${job.result.critique.score}`);
      jobPage(id);
    } catch (e) {
      toast(e.message, 'err'); lines.push('Error: ' + e.message); renderLeft(null, -1, done, lines);
      b.disabled = false; b.innerHTML = `${icon('sparkles')}Try again`;
    }
  };
  $('#go').onclick = go;
  if (opts.run && !r) go();
}

const SECTIONS = [
  ['basics', 'Basics', 'user', p => p.name && p.email],
  ['experience', 'Experience', 'briefcase', p => p.experience],
  ['education', 'Education', 'graduation', p => p.education],
  ['projects', 'Projects', 'code', p => p.projects],
  ['answers', 'Application answers', 'message', p => p.answers],
  ['rules', 'Rules', 'rules', p => p.rules],
];
let profSec = 'basics';
async function profile() {
  const p = await db.getProfile();
  const field = (k, label, hint, ta) => `<label class="f" for="${k}">${label}</label>${ta ? `<textarea id="${k}" data-k="${k}" style="min-height:${ta}px">${esc(p[k])}</textarea>` : `<input id="${k}" data-k="${k}" value="${esc(p[k])}">`}${hint ? `<div class="hint">${hint}</div>` : ''}`;
  const body = {
    basics: `<div class="row2"><div>${field('name', 'Full name')}</div><div>${field('email', 'Email')}</div><div>${field('phone', 'Phone')}</div><div>${field('location', 'Resume location', 'Shown in your resume header. Never replaced by the job\'s city.')}</div></div>${field('links', 'Links', 'LinkedIn, GitHub, portfolio, separated by commas')}${field('summary', 'Summary (optional)', '', 90)}`,
    experience: field('experience', 'Experience', 'For each job: company, title, dates, location, then every real bullet, tool and number you can defend in an interview. Proxa never adds facts that are not here.', 380),
    education: field('education', 'Education', 'Kept exactly as written.', 140),
    projects: field('projects', 'Projects', 'Name | stack | link, then bullets. Each project keeps its own heading.', 260),
    answers: field('answers', 'Approved answers', 'Answers to common application questions (work authorization, start date, salary...). Used only as written.', 260),
    rules: `${field('bannedWords', 'Banned words', 'Comma separated. Checked on every resume.')}${field('rules', 'Hard rules', 'Given to Claude on every step.', 180)}`,
  };
  const doneN = SECTIONS.filter(s => s[3](p)).length;
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Profile</h1><p class="lead">The only source Proxa writes from. Stored in this browser.</p></div><span class="saved" id="saved">${icon('check')}All changes saved</span></div>
  <div class="prof"><nav class="subnav">${SECTIONS.map(([k, t, ic, ok]) => `<a href="javascript:void 0" data-s="${k}" class="${k === profSec ? 'on' : ''}"><span class="flex" style="gap:8px">${icon(ic)}${t}</span>${ok(p) ? `<span class="ok">${icon('check')}</span>` : ''}</a>`).join('')}
    <div style="padding:14px 12px 0"><div class="progress"><i style="width:${doneN / SECTIONS.length * 100}%"></i></div><div class="hint">${doneN} of ${SECTIONS.length} sections filled</div></div></nav>
  <div class="card pad" style="padding-top:6px">${body[profSec]}</div></div></div>`;
  $$('.subnav a[data-s]').forEach(a => a.onclick = () => { profSec = a.dataset.s; profile(); });
  let t; $$('[data-k]').forEach(el => el.oninput = () => {
    $('#saved').innerHTML = '<span class="spin" style="width:11px;height:11px"></span>Saving'; clearTimeout(t);
    t = setTimeout(async () => { const cur = await db.getProfile(); $$('[data-k]').forEach(x => cur[x.dataset.k] = x.value); await db.kvSet('profile', cur); $('#saved').innerHTML = `${icon('check')}All changes saved`; }, 500);
  });
}

async function routines() {
  const s = await db.getSettings(); const jobs = await db.jobsAll(); const q = jobs.filter(j => j.status === 'Queued').length;
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Routines</h1><p class="lead">Proxa works through your queue on a schedule while Chrome is open.</p></div><button class="btn pri" id="rnow" ${q ? '' : 'disabled'}>${icon('play')}Run queue now${q ? ` (${q})` : ''}</button></div>
  ${conn.extension ? '' : `<div class="banner info">${icon('plug')}<div class="grow">Scheduled routines need the Proxa extension, which wakes Chrome at the right time. You can still run the queue by hand.</div></div>`}
  <div class="grid-2" style="grid-template-columns:1fr 1fr">
    <div class="card"><div class="card-h"><h3>Schedules</h3></div><div class="card-b">
      ${s.routines.length ? s.routines.map(r => `<div class="check"><span class="ib" style="width:34px;height:34px;border-radius:9px;background:var(--accent-bg);color:var(--accent-ink);display:grid;place-items:center">${icon('clock')}</span><div class="grow"><b>${esc(r.name)}</b><span>Every day at ${esc(r.time)}</span></div><button class="btn ghost icon sm" data-del="${r.id}" title="Remove">${icon('trash')}</button></div>`).join('')
        : `<p class="t2" style="padding:6px 0 4px">No schedules yet.</p>`}
      <div class="sep"></div><div class="row2" style="align-items:end"><div><label class="f">Name</label><input id="rn" value="Morning resume queue"></div><div><label class="f">Time</label><input id="rt" type="time" value="08:00"></div></div>
      <button class="btn" id="radd" style="margin-top:12px">${icon('plus')}Add schedule</button></div></div>
    <div class="card"><div class="card-h"><h3>What a run does</h3></div><div class="card-b">
      ${[['layers', 'Takes every job in Queued'], ['sparkles', 'Writes, critiques, edits and checks each resume'], ['file', 'Moves it to Resume ready for your review'], ['lock', 'Never applies or sends anything without you']].map(([i, t]) => `<div class="check"><span style="color:var(--accent-ink)">${icon(i)}</span><div class="grow"><b style="font-weight:500">${t}</b></div></div>`).join('')}</div></div>
  </div>
  <div class="card" id="runcard" style="margin-top:16px" hidden><div class="card-h"><h3>Run progress</h3></div><div class="card-b" id="runlog"></div></div></div>`;
  const save = async () => { await db.kvSet('settings', s); if (conn.extension) await bridge.call('routines:set', { routines: s.routines }).catch(e => toast(e.message, 'err')); routines(); };
  $('#radd').onclick = async () => { s.routines.push({ id: uid(), name: $('#rn').value || 'Routine', time: $('#rt').value || '08:00' }); await save(); toast('Schedule added'); };
  $$('[data-del]').forEach(b => b.onclick = async () => { s.routines = s.routines.filter(r => r.id !== b.dataset.del); await save(); });
  $('#rnow').onclick = processQueue;
}
async function processQueue() {
  const card = $('#runcard'), lg = $('#runlog'); if (!card) return; card.hidden = false;
  const p = await db.getProfile(); const q = (await db.jobsAll()).filter(j => j.status === 'Queued');
  const state = q.map(j => ({ j, st: 'waiting', msg: '' }));
  const draw = () => lg.innerHTML = state.map(x => `<div class="check">${logoSq(x.j.company)}<div class="grow"><b>${esc(x.j.title)}</b><span>${esc(x.j.company)} · ${esc(x.msg || x.st)}</span></div>${x.st === 'running' ? '<span class="spin" style="color:var(--accent)"></span>' : x.st === 'done' ? scorePill(x.j.result?.critique?.score) : x.st === 'error' ? '<span class="chip c-rejected">Error</span>' : '<span class="chip">Waiting</span>'}</div>`).join('');
  draw();
  for (const x of state) {
    x.st = 'running'; draw();
    try { x.j.result = await runPipeline(x.j, p, m => { x.msg = m; draw(); }); x.j.status = 'Resume ready'; await db.jobPut(x.j); x.st = 'done'; x.msg = 'Resume ready'; }
    catch (e) { x.st = 'error'; x.msg = e.message; draw(); if (/API key|not connected|sign in/i.test(e.message)) break; }
    draw(); counts();
  }
  bridge.call('notify', { title: 'Proxa', message: 'Routine finished. Resumes are ready to review.' }).catch(() => {});
}

async function settings() {
  const s = await db.getSettings(); await refreshConn(); const c = conn; const me = auth.current();
  const ccOk = c.extensionKey && c.provider === 'claude-code';
  const state = ccOk ? ['ok', 'Connected with your Claude plan', `${c.account ? esc(c.account) + ' · ' : ''}${esc(c.plan || '')} plan. Proxa runs your own Claude Code on this computer.`]
    : c.extensionKey ? ['ok', 'Connected with an API key', 'The key is stored in the Proxa extension.']
    : c.extension ? ['warn', 'Extension found, not signed in', 'Open the Proxa side panel in Chrome and click Sign in to Claude.']
    : ['bad', 'Not connected', 'Install the Proxa extension and connector, then sign in with your Claude plan.'];
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Settings</h1><p class="lead">Account, connection, data and appearance.</p></div></div>
  <div style="display:flex;flex-direction:column;gap:16px;max-width:820px">
  <div class="card"><div class="card-h"><h3>Account</h3>${me.demo ? '<span class="chip c-approved">Demo account</span>' : ''}</div><div class="card-b">
    <div class="flex" style="gap:14px">${avatar(me.name, 44)}<div class="grow"><b style="display:block">${esc(me.name)}</b><span class="muted" style="font-size:12.5px">${esc(me.email)} · on this browser since ${new Date(me.created).toLocaleDateString()}</span></div></div>
    <div class="row2" style="align-items:end"><div><label class="f">Display name</label><input id="acc-name" value="${esc(me.name)}"></div><div><button class="btn" id="acc-save">Save name</button></div></div>
    <div class="flex wrapf" style="margin-top:16px"><button class="btn" id="acc-pw" ${me.demo ? 'disabled title="Not available for the demo account"' : ''}>${icon('lock')}Change password</button><button class="btn" id="acc-out">${icon('logout')}Sign out</button><div class="grow"></div><button class="btn ghost" id="acc-del" style="color:var(--bad)">${icon('trash')}Delete account</button></div>
    <p class="hint" style="margin-top:10px">${icon('lock')} Accounts live only in this browser. Proxa has no server and cannot reset passwords.</p></div></div>
  <div class="card"><div class="card-h"><h3>Claude</h3><button class="btn sm" id="recheck">${icon('refresh')}Check again</button></div><div class="card-b">
    <div class="flex" style="padding:14px;border:1px solid var(--border);border-radius:10px;background:var(--bg)"><span class="dot ${state[0]}"></span><div class="grow"><b style="display:block">${state[1]}</b><span class="muted" style="font-size:12.5px">${state[2]}</span></div></div>
    ${ccOk ? '' : `<div class="steps" style="margin-top:12px">${[['Install the Proxa extension', 'chrome://extensions, Developer mode, Load unpacked, pick proxa-extension', c.extension], ['Install the connector', 'Run proxa-connector/install.ps1 (Windows) or install.sh (Mac), then restart Chrome', c.extension && c.extensionKey], ['Sign in with Claude', 'Click the Proxa icon in Chrome, then Sign in to Claude', c.extensionKey]].map(([t, d, ok], i) => `<div class="step ${ok ? 'done' : ''}"><span class="n">${ok ? icon('check') : i + 1}</span><div><b>${t}</b><span>${d}</span></div></div>`).join('')}</div>`}
    <p class="hint" style="margin-top:12px">${icon('lock')} You sign in on Anthropic's own page. Proxa never sees your password or tokens.</p>
    <details style="margin-top:10px"><summary class="t2" style="cursor:pointer;font-weight:600;font-size:13px">Advanced: use an API key in this browser</summary>
      <div class="row2"><div><label class="f">Anthropic API key</label><input id="k" type="password" placeholder="sk-ant-..." value="${esc(s.apiKey)}"></div><div><label class="f">Model</label><input id="m" value="${esc(s.model)}"></div></div>
      <button class="btn" id="ks" style="margin-top:12px">Save key</button></details></div></div>
  <div class="card"><div class="card-h"><h3>Your data</h3></div><div class="card-b"><p class="t2" style="font-size:13px;margin-bottom:12px">Everything lives in this browser. Export to back up or move to another computer. API keys are never exported.</p>
    <div class="flex wrapf"><button class="btn" id="exp">${icon('download')}Export</button><label class="btn" style="margin:0">${icon('upload')}Import<input id="imp" type="file" accept=".json" hidden></label><div class="grow"></div><button class="btn ghost" id="wipe" style="color:var(--bad)">${icon('trash')}Erase everything</button></div></div></div>
  <div class="card"><div class="card-h"><h3>Appearance</h3></div><div class="card-b"><div class="seg"><button data-th="light" class="${document.documentElement.dataset.theme === 'light' ? 'on' : ''}">${icon('sun')}Light</button><button data-th="dark" class="${document.documentElement.dataset.theme === 'dark' ? 'on' : ''}">${icon('moon')}Dark</button></div></div></div>
  </div></div>`;
  $('#acc-save').onclick = () => { auth.updateName(me.id, $('#acc-name').value); renderMe(); toast('Name saved'); settings(); };
  $('#acc-out').onclick = () => { auth.signOut(); toast('Signed out'); showAuth('signin'); };
  $('#acc-del').onclick = async () => { if (!confirm(`Delete the account ${me.email} and all of its jobs and resumes from this browser? This cannot be undone.`)) return; await db.deleteUserDb(me.id); auth.removeAccount(me.id); toast('Account deleted'); showAuth('signin'); };
  $('#acc-pw').onclick = () => {
    const m = modal('Change password', `<label class="f">Current password</label><input id="pw0" type="password" autocomplete="current-password"><label class="f">New password</label><input id="pw1" type="password" autocomplete="new-password" placeholder="At least 8 characters"><div class="err" id="pwerr"></div>`, `<button class="btn ghost" data-c>Cancel</button><button class="btn pri" id="pwok">Change password</button>`);
    $('[data-c]', m.el).onclick = m.close;
    $('#pwok', m.el).onclick = async () => { try { await auth.changePassword(me.id, $('#pw0', m.el).value, $('#pw1', m.el).value); m.close(); toast('Password changed'); } catch (e) { const er = $('#pwerr', m.el); er.textContent = e.message; er.classList.add('on'); } };
  };
  $('#recheck').onclick = async () => { await settings(); toast('Connection checked'); };
  $('#ks').onclick = async () => { s.apiKey = $('#k').value.trim(); s.model = $('#m').value.trim() || s.model; await db.kvSet('settings', s); toast('Saved'); settings(); };
  $('#exp').onclick = async () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(await db.exportAll(), null, 2)], { type: 'application/json' })); a.download = `proxa-${new Date().toISOString().slice(0, 10)}.json`; a.click(); };
  $('#imp').onchange = async e => { try { await db.importAll(JSON.parse(await e.target.files[0].text())); toast('Imported'); counts(); } catch (x) { toast(x.message, 'err'); } };
  $('#wipe').onclick = async () => { if (confirm('Erase all Proxa data in this browser? This cannot be undone.')) { await db.wipeAll(); toast('Erased'); setTimeout(() => location.reload(), 600); } };
  $$('[data-th]').forEach(b => b.onclick = () => { setTheme(b.dataset.th); settings(); });
}

/* ---------------- find jobs ---------------- */
const SRC = { boards: ['Company boards', 'c-approved'], simplify: ['New-grad list', 'c-interview'], linkedin: ['LinkedIn', 'c-applied'], indeed: ['Indeed', 'c-ready'], google: ['Google Jobs', 'c-offer'], agent: ['Agent', 'c-ready'] };
const AGENT_SITES = ['linkedin', 'indeed', 'google'];
const srcChip = j => `<span class="chip plain ${SRC[j.source]?.[1] || ''}">${esc(SRC[j.source]?.[0] || j.source)}${j.via ? ` · ${esc(j.via)}` : ''}</span>`;
let findState = null, findFilter = 'all', boardsBusy = false, boardsMsg = '';
let agentRun = null;   // { runId, running, agents: {id: {name, task, steps, last, saved, done}}, lines: [], error, summary, saved }
async function getFind() {
  if (!findState) { findState = { opts: { ...FIND_DEFAULTS }, results: [], hidden: [], ranAt: 0, pages: 3, ...(await db.kvGet('finder', {})) }; findState.opts = { ...FIND_DEFAULTS, ...findState.opts, sources: { ...FIND_DEFAULTS.sources, ...(findState.opts?.sources || {}) } }; }
  return findState;
}
const saveFind = () => db.kvSet('finder', findState);
async function inJobsIndex() { const js = await db.jobsAll(); return { keys: new Set(js.map(j => j.foundKey || dedupeKey(j))), urls: new Set(js.map(j => j.url).filter(Boolean)) }; }
const agentReady = () => conn.extension && conn.extensionKey && conn.provider === 'claude-code';
const busyNow = () => boardsBusy || agentRun?.running;
const onFind = () => location.hash.startsWith('#/find');

function mergeResults(st, jobs) {
  const keys = new Set(st.results.map(dedupeKey)); let added = 0;
  for (const j of jobs) { const k = dedupeKey(j); if (keys.has(k)) continue; keys.add(k); st.results.push(j); added++; }
  st.results.sort((a, b) => (b.posted || 0) - (a.posted || 0));
  return added;
}

// ---- live agent events from the extension ----
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
function stepText(name, input) {
  let a = {}; try { a = JSON.parse(input || '{}'); } catch { const m = String(input || '').match(/"(url|find|text)":"([^"]*)/); if (m) a[m[1]] = m[2]; }
  return ({
    tab_open: () => `Opened ${host(a.url) || 'a tab'}`, navigate: () => `Went to ${host(a.url)}${/start=(\d+)/.test(a.url || '') ? ` (from result ${Number(a.url.match(/start=(\d+)/)[1]) + 1})` : /[?&]q=([^&]+)/.test(a.url || '') && /google/.test(a.url) ? `: "${decodeURIComponent(a.url.match(/[?&]q=([^&]+)/)[1]).replace(/\+/g, ' ')}"` : ''}`,
    snapshot: () => (a.find ? `Looking for "${a.find}"` : 'Looking at the page'), click: () => 'Clicked', type: () => `Typed "${a.text || ''}"`, scroll: () => 'Scrolling for more results',
    read_jobs: () => 'Reading the job list', read_job: () => 'Reading a job description', read_text: () => 'Reading the page', save_jobs: () => 'Saving matches',
    ask_user: () => 'Waiting for you in its tab', wait: () => 'Waiting for the page', tab_close: () => 'Closed its tab',
  }[name] || (() => name))();
}
function onAgentEvent(ev) {
  if (!agentRun || agentRun.runId !== ev.runId) agentRun = { runId: ev.runId, running: true, agents: {}, lines: [], saved: 0, started: Date.now() };
  const r = agentRun, ag = id => (r.agents[id] ||= { name: 'Helper', steps: 0, saved: 0, last: 'Starting' });
  if (ev.kind === 'starting') r.lines.push(`Planning a search of ${ev.sites.map(s => SRC[s][0]).join(', ')}, ${ev.pages} page${ev.pages > 1 ? 's' : ''} each`);
  else if (ev.kind === 'spawn') { const a = ag(ev.agent); a.name = ev.name; a.task = ev.task; a.last = 'Starting'; }
  else if (ev.kind === 'tool' && ev.agent !== 'main') { const a = ag(ev.agent); a.steps++; a.last = stepText(ev.name, ev.input); }
  else if (ev.kind === 'text' && ev.agent === 'main') r.lines.push(ev.text);
  else if (ev.kind === 'text' && r.agents[ev.agent]) { r.agents[ev.agent].done = true; r.agents[ev.agent].last = ev.text; }
  else if (ev.kind === 'toolError') r.lastError = `${ev.name}: ${ev.text}`;
  else if (ev.kind === 'needUser') { r.lines.push(`Needs you: ${ev.text}`); toast('An agent needs you in its tab', 'err'); }
  else if (ev.kind === 'result' && ev.text) r.summary = ev.text;
  else if (ev.kind === 'jobs') {
    r.saved += ev.jobs.length;
    const a = Object.values(r.agents).find(x => !x.done && ev.jobs[0] && new RegExp(ev.jobs[0].source, 'i').test(x.name + ' ' + (x.task || ''))); if (a) a.saved += ev.jobs.length;
    getFind().then(st => { mergeResults(st, ev.jobs); saveFind(); if (onFind()) drawResults(); });
  } else if (ev.kind === 'done') {
    r.running = false; r.error = ev.error; r.ms = ev.ms;
    for (const a of Object.values(r.agents)) { if (!a.done && /Waiting|Starting|Reading|Looking|Went|Opened|Saving|Scroll|Clicked|Typed/.test(a.last)) a.last += ' (ended)'; a.done = true; }
    getFind().then(st => { st.ranAt = Date.now(); saveFind(); });
    toast(ev.error && ev.error !== 'Stopped' ? `Agent search stopped: ${ev.error}` : ev.error === 'Stopped' ? 'Search stopped' : `Agent search finished: ${ev.saved} match${ev.saved === 1 ? '' : 'es'}`, ev.error && ev.error !== 'Stopped' ? 'err' : '');
    if (onFind()) find();
  }
  if (onFind()) drawAgents();
}
bridge.on('agent', onAgentEvent);
async function restoreAgent() {
  if (agentRun || !conn.extension) return;
  try {
    const s = await bridge.call('agentStatus', {}, 3000); if (!s) return;
    agentRun = null; for (const ev of s.log) onAgentEvent({ runId: s.runId, ...ev });
    if (agentRun) agentRun.running = s.running;
    if (s.running && onFind()) find();
  } catch {}
}

function drawAgents() {
  const el = $('#f-agents'); if (!el) return;
  const r = agentRun;
  if (!r) { el.hidden = true; return; }
  el.hidden = false;
  const agents = Object.entries(r.agents);
  const secs = Math.round(((r.running ? Date.now() : r.started + (r.ms || 0)) - r.started) / 1000);
  el.innerHTML = `<div class="card-h"><h3>${r.running ? '<span class="spin" style="color:var(--accent);margin-right:8px"></span>AI agent is searching' : r.error && r.error !== 'Stopped' ? 'Agent search stopped' : 'Agent search finished'}</h3>
      <div class="flex"><span class="muted" style="font-size:12px">${r.saved} saved · ${secs >= 60 ? Math.floor(secs / 60) + 'm ' : ''}${secs % 60}s</span>${r.running ? `<button class="btn sm" id="f-stop">${icon('x')}Stop</button>` : ''}</div></div>
    <div class="card-b">
      ${agents.length ? `<div class="agents">${agents.map(([id, a]) => `<div class="agent ${a.done ? 'done' : ''}"><div class="flex" style="gap:8px"><span class="adot"></span><b>${esc(a.name)}</b><span class="muted" style="margin-left:auto;font-size:12px">${a.steps} step${a.steps === 1 ? '' : 's'}${a.saved ? ` · ${a.saved} saved` : ''}</span></div><div class="alast">${esc(String(a.last).slice(0, 220))}</div></div>`).join('')}</div>` : `<div class="t2" style="font-size:13px">${r.running ? 'Claude is planning the search and starting its helper agents...' : ''}</div>`}
      ${r.lines.length || r.summary || r.error ? `<details class="alog" ${r.running ? '' : 'open'}><summary>Coordinator</summary>${[...r.lines, r.summary].filter(Boolean).map(l => `<p>${esc(l).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')}</p>`).join('')}${r.error && r.error !== 'Stopped' ? `<p style="color:var(--bad)">${esc(r.error)}</p>` : ''}</details>` : ''}
    </div>`;
  const stop = $('#f-stop'); if (stop) stop.onclick = async () => { stop.disabled = true; try { await bridge.call('agentStop', { runId: r.runId }, 20000); } catch (e) { toast(e.message, 'err'); } };
}

async function drawResults() {
  const el = $('#f-results'); if (!el) return;
  const st = await getFind(); const idx = await inJobsIndex();
  const visible = st.results.filter(j => !st.hidden.includes(j.id));
  if (findFilter !== 'all' && !visible.some(j => j.source === findFilter)) findFilter = 'all';
  const shown = visible.filter(j => findFilter === 'all' || j.source === findFilter);
  const isIn = j => idx.keys.has(dedupeKey(j)) || idx.urls.has(j.url);
  const counts = Object.fromEntries(Object.keys(SRC).map(k => [k, visible.filter(j => j.source === k).length]));
  const checked = new Set($$('.fsel:checked').map(c => c.closest('.frow').dataset.id));
  el.innerHTML = `<div class="card-h"><h3>${visible.length ? `${visible.length} match${visible.length === 1 ? '' : 'es'}` : 'Matches'}</h3>
      <div class="flex wrapf">${visible.length ? `<div class="seg"><button data-ff="all" class="${findFilter === 'all' ? 'on' : ''}">All ${visible.length}</button>${Object.keys(SRC).filter(k => counts[k]).map(k => `<button data-ff="${k}" class="${findFilter === k ? 'on' : ''}">${SRC[k][0]} ${counts[k]}</button>`).join('')}</div><button class="btn sm" id="f-addsel" disabled>${icon('plus')}Add selected</button>` : ''}</div></div>
    <div style="margin-top:10px">${shown.length ? shown.map(j => `<div class="frow" data-id="${esc(j.id)}">
        <input type="checkbox" class="fsel" ${isIn(j) ? 'disabled' : checked.has(j.id) ? 'checked' : ''}>${logoSq(j.company)}
        <div class="grow" style="min-width:0"><b>${esc(j.title)}</b><span class="s">${esc(j.company)}${j.location ? ' · ' + esc(j.location.slice(0, 70)) : ''}</span>
          <div class="fl">${srcChip(j)}${(j.flags || []).map(f => `<span class="chip plain ${/sponsor|Agency/.test(f) ? 'c-rejected' : ''}">${esc(f)}</span>`).join('')}${j.description ? '<span class="chip plain">Description read</span>' : ''}</div>
          ${j.note ? `<div class="fnote">${icon('sparkles')}${esc(j.note)}</div>` : ''}</div>
        <span class="muted fago">${j.posted ? ago(j.posted) : esc(j.postedText || '')}</span>
        <a class="btn ghost icon sm" href="${esc(j.url)}" target="_blank" rel="noopener noreferrer" title="Open posting">${icon('external')}</a>
        ${isIn(j) ? '<span class="chip c-offer">In Jobs</span>' : `<button class="btn sm" data-add>${icon('plus')}Add</button>`}
        <button class="btn ghost icon sm" data-hide title="Hide">${icon('x')}</button></div>`).join('')
      : `<div class="empty" style="padding:40px 20px"><div class="art">${icon('search')}</div><h3>${busyNow() ? 'Matches will show up here' : st.ranAt ? 'No new matches' : 'Search to see matches'}</h3><p>${busyNow() ? 'Each agent saves jobs as it goes through its pages.' : st.ranAt ? 'Try a wider date range, fewer skip words or more sources.' : 'Company boards work right away. The AI agent searches LinkedIn, Indeed and Google Jobs in your browser.'}</p></div>`}</div>
    ${st.statsText && !busyNow() ? `<div class="hint" style="padding:10px 18px 14px">${esc(st.statsText)}</div>` : ''}`;
  $$('[data-ff]', el).forEach(b => b.onclick = () => { findFilter = b.dataset.ff; drawResults(); });
  const sel = () => $$('.fsel:checked', el); const upd = () => { const b = $('#f-addsel'); if (b) { b.disabled = !sel().length; b.innerHTML = `${icon('plus')}Add ${sel().length || ''} selected`; } };
  $$('.fsel', el).forEach(c => c.onchange = upd); upd();
  $('#f-addsel') && ($('#f-addsel').onclick = async () => { const ids = sel().map(c => c.closest('.frow').dataset.id); const b = $('#f-addsel'); b.disabled = true; for (let i = 0; i < ids.length; i++) { b.innerHTML = `<span class="spin"></span>Adding ${i + 1} of ${ids.length}`; await addFound(st.results.find(j => j.id === ids[i])); } toast(`Added ${ids.length} job${ids.length > 1 ? 's' : ''} to Queued`); drawResults(); });
  $$('[data-add]', el).forEach(b => b.onclick = async () => { const j = st.results.find(x => x.id === b.closest('.frow').dataset.id); b.disabled = true; b.innerHTML = '<span class="spin"></span>Reading'; await addFound(j); toast(`Added ${j.title} to Queued`); drawResults(); });
  $$('[data-hide]', el).forEach(b => b.onclick = async () => { st.hidden.push(b.closest('.frow').dataset.id); await saveFind(); b.closest('.frow').remove(); });
}

async function find() {
  const st = await getFind(); const o = st.opts; await restoreAgent();
  const ext = conn.extension, aReady = agentReady();
  const boardsN = String(o.boards || '').split(',').filter(s => s.trim()).length;
  const srcBox = (k, label, sub, agent) => { const dis = agent && !aReady; return `<label class="srcopt ${o.sources[k] && !dis ? 'on' : ''} ${dis ? 'dis' : ''}"><input type="checkbox" data-src="${k}" ${o.sources[k] && !dis ? 'checked' : ''} ${dis ? 'disabled' : ''}><span class="grow"><b>${label}</b><span>${sub}</span></span></label>`; };
  const why = !ext ? 'Needs the Proxa extension' : conn.provider !== 'claude-code' ? 'Needs Claude plan in the extension' : !conn.extensionKey ? 'Sign in to Claude in the extension' : '';
  view.innerHTML = `<div class="fade"><div class="head"><div><h1>Find jobs</h1><p class="lead">${st.ranAt ? `Last search ${ago(st.ranAt)}. ` : ''}Company boards are read directly. An AI agent searches LinkedIn, Indeed and Google Jobs in your own browser, with a helper agent per site working at the same time.</p></div>
    <button class="btn pri" id="f-go" ${busyNow() ? 'disabled' : ''}>${busyNow() ? '<span class="spin"></span>Searching' : icon('search') + 'Search now'}</button></div>
  <div class="card"><div class="card-b" style="padding-top:16px">
    <div class="frm"><div><label class="f">Keywords</label><input id="f-kw" value="${esc(o.keywords)}"></div><div><label class="f">Location</label><input id="f-loc" value="${esc(o.location)}"></div>
    <div><label class="f">Posted within</label><select id="f-h">${[[24, '24 hours'], [72, '3 days'], [168, '7 days'], [336, '14 days']].map(([v, t]) => `<option value="${v}" ${Number(o.hours) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div><label class="f">Max years asked</label><select id="f-y">${[1, 2, 3, 4, 5, 8, 0].map(v => `<option value="${v}" ${Number(o.maxYears) === v ? 'selected' : ''}>${v ? v + ' years' : 'Any'}</option>`).join('')}</select></div></div>
    <label class="f">Read directly</label><div class="srcs">
      ${srcBox('boards', 'Company boards', `${boardsN} Greenhouse, Lever and Ashby boards`, false)}${srcBox('simplify', 'New-grad list', 'SimplifyJobs, updated daily', false)}</div>
    <div class="flex" style="justify-content:space-between;margin-top:14px"><label class="f" style="margin:0">AI browser agent ${why ? `<span class="chip plain c-rejected" style="margin-left:6px">${esc(why)}</span>` : ''}</label>
      <div class="flex" style="gap:8px"><span class="muted" style="font-size:12.5px">Pages per site</span><select id="f-pages" style="width:auto;padding:5px 28px 5px 10px">${[1, 2, 3, 5, 8, 10].map(v => `<option ${Number(st.pages) === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="srcs" style="margin-top:6px">
      ${srcBox('linkedin', 'LinkedIn', 'Agent goes page by page in a tab, uses your LinkedIn sign-in', true)}${srcBox('indeed', 'Indeed', 'Agent goes page by page in its own tab', true)}${srcBox('google', 'Google Jobs', 'Agent runs several searches in its own tab', true)}</div>
    <details style="margin-top:14px"><summary class="t2" style="cursor:pointer;font-weight:600;font-size:13px">Filters</summary>
      <div class="row2"><div><label class="f">Titles must include one of</label><textarea id="f-roles" style="min-height:90px">${esc(o.roles)}</textarea></div><div><label class="f">Skip titles with</label><textarea id="f-ex" style="min-height:90px">${esc(o.exclude)}</textarea></div></div>
      <div class="row2"><div><label class="f">Skip companies</label><input id="f-skip" value="${esc(o.skipCompanies)}"></div><div style="display:flex;gap:16px;align-items:end;padding-bottom:8px"><label class="flex" style="gap:8px;font-size:13px"><input type="checkbox" id="f-us" style="width:auto" ${o.usOnly ? 'checked' : ''}>US jobs only</label><label class="flex" style="gap:8px;font-size:13px"><input type="checkbox" id="f-def" style="width:auto" ${o.skipDefense ? 'checked' : ''}>Skip defense and clearance jobs</label></div></div>
      <label class="f">Company boards (type:token)</label><textarea id="f-boards" style="min-height:70px">${esc(o.boards)}</textarea><div class="hint">Find a token in the board link: boards.greenhouse.io/<b>stripe</b>, jobs.lever.co/<b>plaid</b>, jobs.ashbyhq.com/<b>ramp</b></div>
      <button class="btn sm ghost" id="f-reset" style="margin-top:10px">${icon('refresh')}Reset filters</button></details>
  </div></div>
  <div class="card" id="f-agents" style="margin-top:16px" hidden></div>
  <div class="card" id="f-prog" style="margin-top:16px" ${boardsBusy || boardsMsg ? '' : 'hidden'}><div class="card-b" id="f-progb" style="padding-top:14px">${boardsMsg}</div></div>
  <div class="card" id="f-results" style="margin-top:16px;overflow:hidden"></div></div>`;

  const read = () => { const n = { ...o, keywords: $('#f-kw').value.trim() || FIND_DEFAULTS.keywords, location: $('#f-loc').value.trim() || FIND_DEFAULTS.location, hours: Number($('#f-h').value), maxYears: Number($('#f-y').value), roles: $('#f-roles').value, exclude: $('#f-ex').value, skipCompanies: $('#f-skip').value, boards: $('#f-boards').value, usOnly: $('#f-us').checked, skipDefense: $('#f-def').checked, sources: { ...o.sources } }; $$('[data-src]').forEach(c => { if (!c.disabled) n.sources[c.dataset.src] = c.checked; }); return n; };
  $$('input,select,textarea', $('.frm').closest('.card')).forEach(el => el.onchange = async () => { st.opts = read(); st.pages = Number($('#f-pages').value); await saveFind(); if (el.dataset.src) el.closest('.srcopt').classList.toggle('on', el.checked); });
  $('#f-reset').onclick = async () => { st.opts = { ...FIND_DEFAULTS }; await saveFind(); find(); };
  $('#f-go').onclick = runFind;
  drawAgents(); drawResults();
}

async function runFind() {
  if (busyNow()) return;
  const st = await getFind(); const o = st.opts; await refreshConn().catch(() => {});
  const direct = o.sources.boards || o.sources.simplify;
  const sites = agentReady() ? AGENT_SITES.filter(s => o.sources[s]) : [];
  if (!direct && !sites.length) return toast('Pick at least one source', 'err');
  st.results = []; st.hidden = []; st.statsText = ''; await saveFind();
  if (sites.length) {
    try { const r = await bridge.call('agentStart', { opts: o, sites, pages: Number(st.pages) || 3, model: 'sonnet', subModel: 'sonnet' }, 30000); agentRun = { runId: r.runId, running: true, agents: {}, lines: [], saved: 0, started: Date.now() }; }
    catch (e) { toast(e.message, 'err'); }
  }
  if (direct) {
    boardsBusy = true; boardsMsg = '';
    if (onFind()) await find();
    const prog = m => { const b = $('#f-progb'); if (b) { $('#f-prog').hidden = false; b.innerHTML = `<div class="check"><span class="spin" style="color:var(--accent)"></span><div class="grow"><b>Company boards${o.sources.simplify ? ' and new-grad list' : ''}</b><span>${esc(m)}</span></div></div>`; } };
    prog('Starting');
    try {
      const r = await searchBoards(o, prog);
      mergeResults(st, r.jobs);
      const top = Object.entries(r.stats?.dropped || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${v} ${k}`).join(', ');
      st.statsText = top ? `Company boards: ${r.stats.seen} listings read, filtered out ${top}.` : '';
      boardsMsg = `<div class="check"><span style="color:var(--good)">${icon('check')}</span><div class="grow"><b>Company boards${o.sources.simplify ? ' and new-grad list' : ''}</b><span>${r.jobs.length} match${r.jobs.length === 1 ? '' : 'es'} from ${r.stats?.seen ?? 0} listings</span></div></div>`;
    } catch (e) { boardsMsg = `<div class="check"><span style="color:var(--bad)">${icon('alert')}</span><div class="grow"><b>Company boards</b><span>${esc(e.message)}</span></div></div>`; }
    boardsBusy = false; st.ranAt = Date.now(); await saveFind();
    if (!agentRun?.running) toast(`${st.results.length} match${st.results.length === 1 ? '' : 'es'} found`);
  }
  if (onFind()) await find();
}

async function addFound(j) {
  if (!j) return;
  let jd = j.description || '', apply = '';
  if (jd.length < 200) {
    const nid = j.nid || (j.url.match(/\/jobs\/view\/(\d+)/) || j.url.match(/[?&]jk=([a-z0-9]+)/i) || [])[1];
    try {
      let d = null;
      if (j.board === 'greenhouse') d = { text: await greenhouseDetail(j) };
      else if (conn.extension) d = await bridge.call('jobDetail', { source: j.source, nid, url: j.url, board: j.board, token: j.token, title: j.title }, 120000);
      if (d?.text) jd = d.text; apply = d?.url && !/google\.com\/search/.test(d.url) ? d.url : '';
    } catch (e) { toast(`${j.company}: ${e.message}`, 'err'); }
  }
  const s = jd ? screenJob({ ...j, description: jd }, makeOpts((await getFind()).opts)) : { flags: j.flags || [] };
  await db.jobPut({ id: uid(), company: j.company, title: j.title, url: apply || j.url, postingUrl: j.url, source: j.source, via: j.via || '', jd, note: j.note || '', status: 'Queued', added: Date.now(), foundKey: dedupeKey(j), warn: s.drop || '', flags: s.flags || [] });
  counts();
}

/* ---------------- auth screens ---------------- */
function showAuth(mode = 'signin', prefill = {}) {
  closeMenu(); $('.app').hidden = true; const box = $('#auth'); box.hidden = false; document.title = (mode === 'signin' ? 'Sign in' : 'Create account') + ' · Proxa';
  const accts = auth.publicUsers(); const signin = mode === 'signin';
  box.innerHTML = `<div class="auth">
  <aside class="auth-art"><a class="brand" href="../" style="padding:0"><span class="mark">P</span><span class="bt"><b>Proxa</b><span>Job search copilot</span></span></a>
    <h2>Every application gets a resume <em>written for it</em>.</h2>
    <ul><li>${icon('check')}Tailored, scored and rule-checked in about 30 seconds</li><li>${icon('check')}Uses your own Claude plan. No API key</li><li>${icon('check')}Your data never leaves this browser</li></ul>
    <div class="mini">${ring(92)}<div><b class="t">Backend Engineer (Python)</b><span class="s">Globex · resume ready</span><div class="chips"><span class="chip c-offer">5/5 checks</span><span class="chip c-ready">Review</span></div></div></div>
    <div class="foot">${icon('lock')}Accounts are stored only in this browser. There is no Proxa server.</div></aside>
  <div class="auth-main"><div class="auth-card fade">
    <h1>${signin ? 'Welcome back' : 'Create your account'}</h1>
    <p class="sub">${signin ? 'Sign in to continue your job search.' : 'Free, private, and set up in two minutes.'}</p>
    ${signin && accts.length ? `<div class="acct-list">${accts.map(a => `<button class="acct" data-email="${esc(a.email)}">${avatar(a.name)}<div class="grow"><b>${esc(a.name)}${a.demo ? ' <span class="chip c-approved plain" style="height:18px;font-size:10.5px;margin-left:4px">Demo</span>' : ''}</b><span>${esc(a.email)}</span></div>${icon('right')}</button>`).join('')}</div><div class="or">or use another account</div>` : ''}
    <button class="btn block" id="a-demo">${icon('sparkles')}Try the demo account</button>
    <div class="or">or ${signin ? 'sign in' : 'sign up'} with email</div>
    <form id="a-form" novalidate>
      ${signin ? '' : '<label class="f" for="a-n">Name</label><input id="a-n" autocomplete="name" placeholder="Your full name">'}
      <label class="f" for="a-e">Email</label><input id="a-e" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(prefill.email || '')}">
      <label class="f" for="a-p">Password</label><div class="pw"><input id="a-p" type="password" autocomplete="${signin ? 'current-password' : 'new-password'}" placeholder="${signin ? 'Your password' : 'At least 8 characters'}"><button type="button" id="a-eye" aria-label="Show password">${icon('eye')}</button></div>
      ${signin ? '<div class="remember"><label><input type="checkbox" id="a-rem" checked>Keep me signed in</label><a href="javascript:void 0" id="a-forgot">Forgot password?</a></div>' : '<div class="hint">Your account stays on this computer. Pick a password you will remember: Proxa cannot reset it.</div>'}
      <div class="err" id="a-err"></div>
      <button class="btn pri block" style="margin-top:16px" id="a-sub" type="submit">${signin ? 'Sign in' : 'Create account'}</button>
    </form>
    <div class="switch">${signin ? 'New to Proxa? <a href="javascript:void 0" id="a-sw">Create an account</a>' : 'Already have an account? <a href="javascript:void 0" id="a-sw">Sign in</a>'}</div>
    <div class="testuser">${icon('users')}<div class="grow">Test user<br><code>${auth.DEMO.email}</code> · <code>${auth.DEMO.password}</code></div><button class="btn sm" id="a-fill" type="button">Fill in</button></div>
  </div></div></div>`;
  const err = m => { const e = $('#a-err'); e.textContent = m; e.classList.toggle('on', !!m); };
  const busy = (b, on, label) => { b.disabled = on; b.innerHTML = on ? '<span class="spin"></span>' + label : b.dataset.label; };
  $('#a-sub').dataset.label = $('#a-sub').innerHTML; $('#a-demo').dataset.label = $('#a-demo').innerHTML;
  $$('.acct').forEach(b => b.onclick = () => { $('#a-e').value = b.dataset.email; $('#a-p').focus(); err(''); });
  $('#a-eye').onclick = () => { const p = $('#a-p'); p.type = p.type === 'password' ? 'text' : 'password'; };
  $('#a-sw').onclick = () => showAuth(signin ? 'signup' : 'signin', { email: $('#a-e').value });
  $('#a-fill').onclick = () => { if (!signin) return showAuth('signin', { email: auth.DEMO.email }); $('#a-e').value = auth.DEMO.email; $('#a-p').value = auth.DEMO.password; err(''); };
  if (prefill.email === auth.DEMO.email && signin) $('#a-p').value = auth.DEMO.password;
  $('#a-forgot') && ($('#a-forgot').onclick = async () => {
    const email = $('#a-e').value.trim().toLowerCase(); const a = auth.publicUsers().find(x => x.email === email);
    if (!a) return err('Proxa has no server, so it cannot email a reset link. Enter your email above to remove that account from this browser and start again.');
    if (confirm(`Proxa cannot reset passwords. Remove the account ${a.email} and all its data from this browser so you can create it again?`)) { await db.deleteUserDb(a.id); auth.removeAccount(a.id); toast('Account removed'); showAuth('signup', { email }); }
  });
  $('#a-demo').onclick = async () => {
    const b = $('#a-demo'); busy(b, true, 'Opening demo'); err('');
    try { const r = await auth.demoLogin(); db.useUser(r.user.id); if (r.fresh || !(await db.jobsAll()).length) await loadDemo(); location.hash = '#/home'; await enterApp(); toast(`Signed in as the demo user`); }
    catch (e) { err(e.message); busy(b, false); }
  };
  $('#a-form').onsubmit = async e => {
    e.preventDefault(); const b = $('#a-sub'); err(''); busy(b, true, signin ? 'Signing in' : 'Creating account');
    try {
      if (signin) { const u = await auth.signIn($('#a-e').value, $('#a-p').value, $('#a-rem').checked); db.useUser(u.id); if (u.demo && !(await db.jobsAll()).length) await loadDemo(); await enterApp(); toast(`Welcome back, ${u.name.split(' ')[0]}`); }
      else { const u = await auth.signUp({ name: $('#a-n').value, email: $('#a-e').value, password: $('#a-p').value }); db.useUser(u.id); await db.kvSet('profile', { name: u.name, email: u.email }); showOnboarding(0); }
    } catch (x) { err(x.message); busy(b, false); }
  };
  (signin && prefill.email ? $('#a-p') : signin ? $('#a-e') : $('#a-n')).focus();
}

async function showOnboarding(step = 0) {
  const u = auth.current(); if (!u) return showAuth();
  $('.app').hidden = true; const box = $('#auth'); box.hidden = false; document.title = 'Welcome · Proxa';
  const p = await db.getProfile(); let body = '';
  if (step === 0) body = `<h1>Welcome, ${esc(u.name.split(' ')[0])}</h1><p class="sub">A few details for your resume header. You can change them any time in Profile.</p>
    <div class="card pad" style="padding-top:4px"><div class="row2"><div><label class="f">Resume location</label><input id="o-loc" placeholder="Boston, MA" value="${esc(p.location)}"></div><div><label class="f">Phone</label><input id="o-ph" placeholder="(617) 555-0100" value="${esc(p.phone)}"></div></div>
    <label class="f">Links</label><input id="o-ln" placeholder="linkedin.com/in/you, github.com/you" value="${esc(p.links)}"></div>`;
  if (step === 1) {
    const c = await refreshConn(); const ok = c.extensionKey || c.localKey;
    body = `<h1>Connect Claude</h1><p class="sub">Proxa writes with your own Claude plan through Claude Code on this computer. No API key needed.</p>
    <div class="card pad"><div class="flex" style="padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--bg)"><span class="dot ${ok ? 'ok' : c.extension ? 'warn' : 'bad'}"></span><div class="grow"><b style="display:block">${ok ? 'Connected' + (c.plan ? ` (${esc(c.plan)} plan)` : '') : c.extension ? 'Extension found, not signed in' : 'Not connected yet'}</b><span class="muted" style="font-size:12.5px">${ok ? 'You are ready to create resumes.' : 'You can finish this later in Settings.'}</span></div><button class="btn sm" id="o-chk">${icon('refresh')}Check</button></div>
    ${ok ? '' : `<div class="steps" style="margin-top:10px">${[['Install the Proxa extension', 'chrome://extensions, Developer mode, Load unpacked, pick proxa-extension'], ['Install the connector', 'Run proxa-connector/install.ps1 (Windows) or install.sh (Mac), restart Chrome'], ['Sign in with Claude', 'Click the Proxa icon in Chrome, then Sign in to Claude']].map(([t, d], i) => `<div class="step"><span class="n">${i + 1}</span><div><b>${t}</b><span>${d}</span></div></div>`).join('')}</div>`}</div>`;
  }
  if (step === 2) body = `<h1>Your experience</h1><p class="sub">Paste your resume or experience. Proxa only writes from what is here, so include every real bullet, tool and number.</p>
    <div class="card pad"><textarea id="o-exp" style="min-height:240px" placeholder="Acme Corp | Software Engineer | Jan 2024 - Present | Boston, MA&#10;- Built REST APIs in Python serving 40k daily requests">${esc(p.experience)}</textarea><div class="hint">Add education, projects and approved answers later in Profile.</div></div>`;
  box.innerHTML = `<div class="onb"><div class="onb-card fade">
    <div class="flex" style="justify-content:space-between;margin-bottom:22px"><span class="brand" style="padding:0"><span class="mark">P</span><span class="bt"><b>Proxa</b></span></span><span class="muted" style="font-size:12.5px">Step ${step + 1} of 3</span></div>
    <div class="onb-steps">${[0, 1, 2].map(i => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div>${body}
    <div class="onb-foot"><button class="btn ghost" id="o-skip">${step < 2 ? 'Skip for now' : 'Do this later'}</button><div class="flex">${step > 0 ? '<button class="btn" id="o-back">Back</button>' : ''}<button class="btn pri" id="o-next">${step < 2 ? 'Continue' : 'Go to Proxa'}${icon('right')}</button></div></div></div></div>`;
  const save = async () => { const cur = await db.getProfile(); if (step === 0) { cur.location = $('#o-loc').value.trim(); cur.phone = $('#o-ph').value.trim(); cur.links = $('#o-ln').value.trim(); } if (step === 2) cur.experience = $('#o-exp').value; await db.kvSet('profile', cur); };
  const finish = async () => { location.hash = '#/home'; await enterApp(); toast('You are all set'); };
  $('#o-next').onclick = async () => { await save(); step < 2 ? showOnboarding(step + 1) : finish(); };
  $('#o-skip').onclick = () => step < 2 ? showOnboarding(step + 1) : finish();
  $('#o-back') && ($('#o-back').onclick = () => showOnboarding(step - 1));
  $('#o-chk') && ($('#o-chk').onclick = () => showOnboarding(1));
}

/* ---------------- account menu ---------------- */
function renderMe() {
  const u = auth.current(); if (!u) return;
  const av = $('#me-av'); av.textContent = initials(u.name); av.style.background = `hsl(${hue(u.name)} 45% 46%)`;
  $('#me-name').textContent = u.name; $('#me-email').textContent = u.demo ? 'Demo account' : u.email;
}
function closeMenu() { $('.menu')?.remove(); }
function openMenu() {
  if ($('.menu')) return closeMenu();
  const u = auth.current(); const r = $('#me').getBoundingClientRect(); const dark = document.documentElement.dataset.theme === 'dark';
  const m = document.createElement('div'); m.className = 'menu';
  m.style.left = r.left + 'px'; m.style.bottom = (innerHeight - r.top + 6) + 'px'; m.style.width = Math.max(230, r.width) + 'px';
  m.innerHTML = `<div class="mh"><b>${esc(u.name)}</b><span>${esc(u.email)}</span></div>
    <a href="#/profile">${icon('user')}Profile</a><a href="#/settings">${icon('sliders')}Settings</a>
    <button data-a="theme">${icon(dark ? 'sun' : 'moon')}${dark ? 'Light' : 'Dark'} mode</button>
    <div class="sep" style="margin:4px 0"></div>
    <button data-a="switch">${icon('users')}Switch account</button><button data-a="out" class="danger">${icon('logout')}Sign out</button>`;
  document.body.append(m);
  m.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (e.target.closest('a')) return closeMenu();
    if (a === 'theme') { toggleTheme(); closeMenu(); }
    if (a === 'switch') { auth.signOut(); showAuth('signin'); }
    if (a === 'out') { auth.signOut(); toast('Signed out'); showAuth('signin'); }
  };
  setTimeout(() => document.addEventListener('mousedown', function h(e) { if (!m.contains(e.target) && !e.target.closest('#me')) { closeMenu(); document.removeEventListener('mousedown', h); } }), 0);
}
$('#me').onclick = openMenu;

/* ---------------- router ---------------- */
async function enterApp() {
  const u = auth.current(); if (!u) return showAuth();
  db.useUser(u.id); $('#auth').hidden = true; $('#auth').innerHTML = ''; $('.app').hidden = false; document.title = 'Proxa';
  renderMe(); await refreshConn().catch(() => {}); counts(); route();
}
function demoBar(u) {
  const el = $('#demobar');
  el.innerHTML = u?.demo ? `<div class="demo-bar">${icon('sparkles')}<div class="grow"><b>Demo account.</b> Everything here is sample data, so try anything.</div><button class="btn sm" id="d-reset">${icon('refresh')}Reset demo</button><button class="btn sm pri" id="d-own">Create my account</button></div>` : '';
  if (!u?.demo) return;
  $('#d-reset').onclick = async () => { await db.wipeAll(); await loadDemo(); counts(); route(); toast('Demo data reset'); };
  $('#d-own').onclick = () => { auth.signOut(); showAuth('signup'); };
}
async function route() {
  const u = auth.current(); if (!u) return showAuth('signin');
  if ($('.app').hidden) return enterApp();
  closeMenu(); demoBar(u);
  const [path, qs] = (location.hash.slice(1) || '/home').split('?');
  const [, page, arg] = path.split('/');
  const navKey = page === 'job' ? 'jobs' : page || 'home';
  $$('.nav[data-n]').forEach(a => a.classList.toggle('on', a.dataset.n === navKey));
  window.scrollTo(0, 0);
  if (page === 'job') return jobPage(arg, { run: /run=1/.test(qs || '') });
  ({ home, jobs, find, profile, routines, settings }[page] || home)();
}
window.addEventListener('hashchange', route);
$('#nav-add').onclick = e => { e.preventDefault(); addJob(); };
document.addEventListener('keydown', e => { if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !$('.app').hidden && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !$('.scrim')) { e.preventDefault(); addJob(); } });
window.addEventListener('message', e => { if (e.source === window && e.data?.proxa === 'ext-event' && e.data.name === 'run-routines' && auth.current()) { location.hash = '#/routines'; setTimeout(() => processQueue(), 500); } });
(async () => {
  // Test hook: #/...?demo=1 signs in as the demo user with sample data.
  if (/demo=1/.test(location.hash) && !auth.current()?.demo) { auth.signOut(); const r = await auth.demoLogin(); db.useUser(r.user.id); if (r.fresh || !(await db.jobsAll()).length) await loadDemo(); }
  auth.current() ? enterApp() : showAuth('signin');
})();