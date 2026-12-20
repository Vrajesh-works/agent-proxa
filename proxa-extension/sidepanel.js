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
