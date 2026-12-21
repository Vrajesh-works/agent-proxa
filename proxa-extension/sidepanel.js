// Proxa side panel: the Claude connection, and autofill (C6c, C7). fill.js is loaded before this module, for its
// pure checks (proxaSameForm, proxaSameCompany, proxaQuestionKey); it is injected into the tab only on a click.
import { checkAnswer } from './core/trace.js';

const $ = id => document.getElementById(id);
const send = (op, payload) => chrome.runtime.sendMessage({ op, payload }).then(r => { if (!r?.ok) throw new Error(r?.error || 'Error'); return r.data; });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function render() {
  const s = await send('status');
  $('c-cc').classList.toggle('on', s.provider === 'claude-code');
  $('c-key').classList.toggle('on', s.provider === 'api-key');
  $('ccm').value = s.model;
  const cc = s.claudeCode;
  let st, act = '';
  if (!cc.connector) { st = '<span class="bad">Proxa Connector not installed.</span>'; act = '<p>Run <code>proxa-connector\\install.ps1</code> (Windows) or <code>install.sh</code> (Mac), then restart Chrome.</p>'; }
  else if (!cc.installed) { st = '<span class="bad">Claude Code not found.</span>'; act = '<p><a href="https://claude.com/claude-code" target="_blank">Install Claude Code</a>, then click Check again.</p><button class="sec" id="re">Check again</button>'; }
  else if (!cc.loggedIn) { st = '<span class="bad">Not signed in.</span>'; act = '<button id="li">Sign in to Claude</button> <button class="sec" id="re">Check again</button>'; }
  else { st = `<span class="ok">Connected</span> as ${esc(cc.email)} (${esc(cc.plan)}${cc.org ? ', ' + esc(cc.org) : ''})`; act = s.provider === 'claude-code' ? '' : '<button id="use">Use this</button>'; }
  $('cc-st').innerHTML = st; $('cc-act').innerHTML = act;
  $('key-st').innerHTML = s.hasKey ? '<span class="ok">Key saved.</span>' : '';
  $('li') && ($('li').onclick = async () => { await send('claudeLogin'); $('cc-st').textContent = 'Finish signing in in the window that opened, then click Check again.'; });
  $('re') && ($('re').onclick = render);
  $('use') && ($('use').onclick = async e => { e.stopPropagation(); await send('setProvider', { provider: 'claude-code' }); render(); });
}
$('ccm').onchange = async () => { await send('setProvider', { provider: 'claude-code', model: $('ccm').value }); render(); };
$('s').onclick = async e => {
  e.stopPropagation();
  const key = $('k').value.trim();
  if (!key.startsWith('sk-ant-')) { $('key-st').textContent = 'That does not look like an Anthropic key.'; return; }
  await send('setKey', { key }); await send('setProvider', { provider: 'api-key' }); $('k').value = ''; render();
};
$('c-key').onclick = async e => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return; const s = await send('status'); if (s.hasKey) { await send('setProvider', { provider: 'api-key' }); render(); } };
render().catch(e => ($('cc-st').textContent = e.message));

// ---- Autofill (C6c, C7). Handoffs come from the Proxa app through background.js. ----
const SITES = chrome.runtime.getManifest().optional_host_permissions;   // ['https://*/*'] (C7b)
const until = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const say = html => { $('fill-st').innerHTML = html; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const live = all => Object.values(all || {}).filter(r => r?.validUntil > Date.now()).sort((a, b) => b.at - a.at);
const signature = list => list.map(r => `${r.jobId}:${r.at}`).join('|');
async function fills() { return live((await chrome.storage.local.get('fills')).fills); }
let shown = '';

async function renderFills() {
  const list = await fills();
  shown = signature(list);
  if (!list.length) { $('fl').innerHTML = 'No approved resumes waiting. In the Proxa app, approve a resume, then click <b>Autofill</b>.'; return; }
  // What Fill will put in the form is shown before the click: the contact values, the history, the kept answers, and
  // the exact PDF behind View resume.
  const values = r => ['fullName', 'email', 'phone', 'location', 'linkedin', 'github', 'website'].map(k => r.fields?.[k]).filter(Boolean).join(' · ');
  const history = r => [plural(r.profile?.experience?.length || 0, 'role'), plural(r.profile?.education?.length || 0, 'school')].join(', ');
  $('fl').innerHTML = list.map((r, i) => `<div class="job"><b>${esc(r.title)}</b><span class="mut">${esc(r.company)} · Approval valid until ${esc(until(r.validUntil))}</span>
    <span class="mut">Will fill: ${esc(values(r))} · ${esc(history(r))} · <span data-kept="${i}">${esc(plural(Object.keys(r.answers || {}).length, 'kept answer'))}</span></span>
    <div class="row"><button data-fill="${i}">Fill this tab</button><button class="sec" data-draft="${i}">Draft answers</button>${r.formUrl ? `<button class="sec" data-open="${i}">Open form</button>` : ''}<button class="sec" data-view="${i}">View resume</button></div>
    <div class="drafts" id="dr-${i}" aria-live="polite"></div></div>`).join('')
    + '<p class="mut">Fill sets your contact details, work history, education and Profile answers, picks the matching option in questions it recognizes, and attaches the approved resume. It fills only empty fields and never ticks a checkbox. Draft answers writes the open questions on the page from your master resume; you read and keep each one. Proxa never submits: check every field, then submit the form yourself.</p>'
    + '<button class="sec" id="fill-clear">Clear all</button>';
  document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => chrome.tabs.create({ url: list[b.dataset.open].formUrl }));
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
    const bytes = Uint8Array.from(atob(list[b.dataset.view].pdf.base64), c => c.charCodeAt(0));
    chrome.tabs.create({ url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })) });
  });
  const act = run => run().catch(e => e.confirm ? askOrigin(e.rec, e.confirm, () => act(run)) : say(`<span class="bad">${esc(e.message)}</span>`));
  const withRec = r => e => { e.rec = r; throw e; };
  document.querySelectorAll('[data-fill]').forEach(b => b.onclick = () => { const r = list[b.dataset.fill]; act(() => fillTab(r).catch(withRec(r))); });
  document.querySelectorAll('[data-draft]').forEach(b => b.onclick = () => { const r = list[b.dataset.draft]; act(() => draft(r, $(`dr-${b.dataset.draft}`), b).catch(withRec(r))); });
  $('fill-clear').onclick = async () => { await chrome.storage.local.set({ fills: {} }); say(''); renderFills(); };
}

// The tab Proxa may read or fill for this approval: permission first (Chrome's prompt needs the click), then the form
// check: sameForm when the job has a known form address, else the page must name the company (C7b).
async function target(r) {
  if (!(await chrome.permissions.request({ origins: SITES }))) throw new Error('Proxa needs Chrome\'s permission for https sites before it can read or fill a form. It uses it only when you click Fill or Draft answers.');
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const rec = (await fills()).find(x => x.jobId === r.jobId);
  if (!rec) { renderFills(); throw new Error('That approval expired or was withdrawn. Approve the resume again in Proxa.'); }
  if (!tab?.url?.startsWith('https://')) throw new Error('Open the application form in this window, then try again.');
  const run = async (func, args = []) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0]?.result;
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['fill.js'] });
  if (rec.formUrl) {
    if (!globalThis.proxaSameForm(tab.url, rec.formUrl)) throw new Error(`This tab is not the application form for ${rec.title} at ${rec.company}. Click Open form, then try again.`);
  } else {
    if (!globalThis.proxaSameCompany(await run(() => globalThis.proxaPage()), rec.company)) {
      throw new Error(`This page does not name ${rec.company}, so Proxa will not put this resume on it. Open ${rec.company}'s application form, then try again.`);
    }
    // A page controls its own title and heading, so the user confirms the site itself, once per approval (C7b).
    const origin = new URL(tab.url).origin;
    if (rec.origin !== origin) throw Object.assign(new Error('Confirm the site first.'), { confirm: origin });
  }
  return { rec, run };
}
function askOrigin(r, origin, retry) {
  const host = new URL(origin).host;
  say(`<p>Proxa does not know ${esc(r.company)}'s form address. This tab is on <b>${esc(host)}</b>.</p>
    <p>Use it only if this is ${esc(r.company)}'s own application site. Proxa will fill for <b>${esc(r.title)}</b> on this site only.</p>
    <div class="row"><button id="origin-ok">Yes, use ${esc(host)}</button><button class="sec" id="origin-no">Cancel</button></div>`);
  $('origin-ok').onclick = async () => {
    const { fills: all = {} } = await chrome.storage.local.get('fills');
    if (all[r.jobId]) { all[r.jobId].origin = origin; await chrome.storage.local.set({ fills: all }); }
    say(''); retry();
  };
  $('origin-no').onclick = () => say('');
}

// C7e: what was filled, what was left (by label), click-only pickers, and the required fields still empty.
const items = (xs, max = 25) => `<ul class="rep">${xs.slice(0, max).map(x => `<li>${esc(x)}</li>`).join('')}${xs.length > max ? `<li class="mut">and ${xs.length - max} more</li>` : ''}</ul>`;
async function fillTab(r) {
  const { rec, run } = await target(r);
  const out = (await run(x => globalThis.proxaFill(x), [rec])) || { filled: [], left: [], widgets: [], required: 0 };
  const fields = out.filled.filter(f => f.key !== 'resume'), attached = out.filled.some(f => f.key === 'resume');
  say(`<p><b>${fields.length ? `Filled ${plural(fields.length, 'field')}` : 'Filled no fields'}</b>${attached ? ` and attached <b>${esc(rec.pdf.name)}</b>` : '. No empty resume upload was found'}.</p>`
    + (fields.length ? `<details><summary>What Proxa filled</summary>${items(fields.map(f => f.label))}</details>` : '')
    + (out.left.length ? `<p class="sub">Left for you</p>${items(out.left)}` : '')
    + (out.widgets.length ? `<p class="sub">Pickers that need your click</p>${items(out.widgets)}` : '')
    + `<p>${out.required ? `<b>${plural(out.required, 'required field')} still empty.</b> ` : ''}Filled fields are outlined in orange. Check the form, then submit it yourself. On a form with several pages, press Next and click Fill again.</p>`);
}

// ---- Draft answers (C7c): Claude drafts from the master, the profile and the job only; each draft is checked. ----
const PROBLEM = { 'new-number': d => `a number not in your master (${d})`, 'new-term': d => `a name or tool not in your master (${d})`, dash: () => 'a dash', 'banned-word': d => `a banned word (${d})`, malformed: () => 'not text' };
const problems = c => c.problems.map(p => (PROBLEM[p.rule] || (() => p.rule))(p.detail)).join('; ');
const SYSTEM = banned => `You draft answers to job application questions for the applicant, in their own voice (first person).
Use only facts in the MASTER RESUME and PROFILE. Never invent employers, titles, tools, skills, numbers, dates or achievements; any number you write must appear in the master exactly.
You may name the company and the job title from JOB. Use the job description only to choose which of the applicant's real facts are relevant; never claim a tool or skill that appears only in the job description.
No dashes of any kind: use commas or periods.${banned ? ` Never use these words: ${banned}.` : ''}
Each answer is 2 to 4 plain sentences, under 110 words. If a question cannot be answered truthfully from these facts, give an empty string for it.
Reply with JSON only, no prose: {"answers": ["...", "..."]}, one string per question, in the order given.`;
const PROFILE_FOR_DRAFT = ['authorized', 'sponsorship', 'relocate', 'availableDate', 'salary'];

async function draft(r, box, button) {
  button.disabled = true;
  try {
    const { rec, run } = await target(r);
    const questions = ((await run(() => globalThis.proxaQuestions())) || []).slice(0, 12);
    if (!questions.length) { box.innerHTML = '<p class="mut">No open questions on this page. Fill handles the rest.</p>'; return; }
    const key = q => globalThis.proxaQuestionKey(q), kept = rec.answers || {};
    const todo = questions.filter(q => !kept[key(q)]);
    const answers = {};
    if (todo.length) {
      box.innerHTML = `<p class="mut">Drafting ${plural(todo.length, 'answer')} with Claude...</p>`;
      const profile = Object.fromEntries(PROFILE_FOR_DRAFT.filter(k => rec.profile?.[k]).map(k => [k, rec.profile[k]]));
      const user = `MASTER RESUME:\n${JSON.stringify(rec.facts.master)}\n\nPROFILE:\n${JSON.stringify(profile)}\n\nJOB:\n${rec.facts.job.title} at ${rec.facts.job.company}\n${rec.facts.job.description.slice(0, 6000)}\n\nQUESTIONS:\n${todo.map((q, i) => `${i + 1}. ${q}`).join('\n')}`;
      const { text } = await send('claude', { system: SYSTEM(rec.bannedWords), messages: [{ role: 'user', content: user }], max_tokens: 3000 });
      let list;
      try { list = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)).answers; } catch { throw new Error('Claude\'s reply could not be read. Click Draft answers again.'); }
      todo.forEach((q, i) => { answers[key(q)] = typeof list?.[i] === 'string' ? list[i].trim() : ''; });
    }
    showDrafts(rec, questions, answers, box);
  } finally { button.disabled = false; }
}

function showDrafts(rec, questions, drafted, box) {
  const key = q => globalThis.proxaQuestionKey(q), kept = rec.answers || {};
  const extra = [rec.facts.job.company, rec.facts.job.title, ...PROFILE_FOR_DRAFT.map(k => rec.profile?.[k])].filter(Boolean).join('\n');
  const check = t => checkAnswer(t, rec.facts.master, { extra, bannedWords: rec.bannedWords });
  box.innerHTML = questions.map((q, i) => `<div class="draft"><label for="da-${rec.jobId}-${i}">${esc(q)}</label>
    <textarea id="da-${rec.jobId}-${i}" rows="4" spellcheck="true"></textarea><p class="chk" role="status"></p>
    <label class="keep"><input type="checkbox"> Keep this answer</label></div>`).join('')
    + '<p class="mut">Kept answers are filled when you click Fill. Edit any draft first; text you rewrite is your own.</p>';
  box.querySelectorAll('.draft').forEach((el, i) => {
    const q = questions[i], k = key(q), ta = el.querySelector('textarea'), status = el.querySelector('.chk'), keep = el.querySelector('input');
    const wasKept = typeof kept[k] === 'string';
    const original = wasKept ? kept[k] : drafted[k] || '';
    const failed = !wasKept && !!original && !check(original).ok;   // a Claude draft that fails cannot be kept as written
    ta.value = original; keep.checked = wasKept;
    const update = () => {
      const v = ta.value.trim(), edited = v !== original.trim(), c = v ? check(v) : null;
      if (!v) status.innerHTML = original ? '<span class="mut">Nothing to fill. Write an answer, or leave this question for the form.</span>'
        : '<span class="mut">Claude found nothing in your master that answers this truthfully. Write your own answer, or leave it.</span>';
      else if (c.ok) status.innerHTML = `<span class="ok">${edited || wasKept ? 'Your text passes' : 'Passes'} the truthfulness check</span>`;
      else if (!edited && failed) status.innerHTML = `<span class="bad">Flagged: ${esc(problems(c))}. Edit it before you keep it.</span>`;
      else status.innerHTML = `<span class="warn">Your text has ${esc(problems(c))}. You may keep it; it is your own.</span>`;
      keep.disabled = !v || (!edited && failed);
      if (keep.disabled && keep.checked) { keep.checked = false; save(); }
    };
    const save = () => keepAnswer(rec.jobId, k, keep.checked ? ta.value.trim() : '');
    ta.oninput = update;
    ta.onchange = () => { if (keep.checked) save(); };
    keep.onchange = save;
    update();
  });
}

async function keepAnswer(jobId, k, text) {
  const { fills: all = {} } = await chrome.storage.local.get('fills');
  const r = all[jobId];
  if (!r) return;
  r.answers = { ...(r.answers || {}) };
  if (text) r.answers[k] = text.slice(0, 4000); else delete r.answers[k];
  await chrome.storage.local.set({ fills: all });
  const i = live(all).findIndex(x => x.jobId === jobId), span = document.querySelector(`[data-kept="${i}"]`);
  if (span) span.textContent = plural(Object.keys(r.answers).length, 'kept answer');
}

// Re-render only when the approvals themselves change, not when an answer is kept (that would close the drafts).
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.fills && signature(live(c.fills.newValue)) !== shown) renderFills(); });
renderFills();
