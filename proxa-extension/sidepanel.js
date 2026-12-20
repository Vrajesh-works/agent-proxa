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

// ---- Autofill (C6c). Handoffs come from the Proxa app (background.js); fill.js is loaded above for proxaSameForm. ----
const ATS = chrome.runtime.getManifest().optional_host_permissions;
const until = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const say = html => { $('fill-st').innerHTML = html; };
async function fills() {
  const { fills = {} } = await chrome.storage.local.get('fills');
  return Object.values(fills).filter(r => r?.validUntil > Date.now()).sort((a, b) => b.at - a.at);
}
async function renderFills() {
  const list = await fills();
  if (!list.length) { $('fl').innerHTML = 'No approved resumes waiting. In the Proxa app, approve a resume, then click <b>Autofill</b>.'; return; }
  // What Fill will put in the form is shown before the click: the contact values, and the exact PDF behind View resume.
  const values = r => ['fullName', 'email', 'phone', 'location', 'linkedin', 'github', 'website'].map(k => r.fields?.[k]).filter(Boolean).join(' · ');
  $('fl').innerHTML = list.map((r, i) => `<div class="job"><b>${esc(r.title)}</b><span class="mut">${esc(r.company)} · Approval valid until ${esc(until(r.validUntil))}</span>
    <span class="mut">Will fill: ${esc(values(r))}</span>
    <div class="row"><button data-fill="${i}">Fill this tab</button>${r.formUrl ? `<button class="sec" data-open="${i}">Open form</button>` : ''}<button class="sec" data-view="${i}">View resume</button></div></div>`).join('')
    + '<p class="mut" style="margin-top:10px">Fill sets your name, email, phone, location and links from your master resume and attaches the approved resume. Some sites read the file as soon as it is attached. Proxa never submits: check every field, then submit the form yourself.</p>'
    + '<button class="sec" id="fill-clear">Clear all</button>';
  document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => chrome.tabs.create({ url: list[b.dataset.open].formUrl }));
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
    const bytes = Uint8Array.from(atob(list[b.dataset.view].pdf.base64), c => c.charCodeAt(0));
    chrome.tabs.create({ url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })) });
  });
  document.querySelectorAll('[data-fill]').forEach(b => b.onclick = () => fillTab(list[b.dataset.fill]).catch(e => say(`<span class="bad">${esc(e.message)}</span>`)));
  $('fill-clear').onclick = async () => { await chrome.storage.local.set({ fills: {} }); say(''); renderFills(); };
}
async function fillTab(r) {
  // Chrome shows its own permission prompt the first time. It must be the first call after the click.
  if (!(await chrome.permissions.request({ origins: ATS }))) return say('Proxa needs your permission for Greenhouse, Lever and Ashby forms before it can fill one.');
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const rec = (await fills()).find(x => x.jobId === r.jobId);
  if (!rec) { renderFills(); return say('That approval expired or was withdrawn. Approve the resume again in Proxa.'); }
  if (!tab?.url || !globalThis.proxaSameForm(tab.url, rec.formUrl)) {
    return say(`This tab is not the application form for <b>${esc(rec.title)}</b> at ${esc(rec.company)}. ${rec.formUrl ? 'Click Open form, then Fill.' : 'Proxa can fill Greenhouse, Lever and Ashby forms only.'}`);
  }
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['fill.js'] });
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: x => globalThis.proxaFill(x), args: [rec] });
  const out = res?.result || { filled: [], left: 0 };
  const fields = out.filled.filter(k => k !== 'resume').length, attached = out.filled.includes('resume');
  say(`${fields ? `Filled ${fields} field${fields > 1 ? 's' : ''}` : 'Filled no fields (they were not empty or not recognized)'}${attached ? ` and attached <b>${esc(rec.pdf.name)}</b>` : '. No empty resume upload was found'}.`
    + `${out.left ? ` <b>${out.left} required field${out.left > 1 ? 's' : ''}</b> left for you.` : ''} Filled fields are outlined in orange. Check the form, then submit it yourself.`);
}
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.fills) renderFills(); });
renderFills();
