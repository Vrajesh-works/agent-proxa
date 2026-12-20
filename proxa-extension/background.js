// Proxa service worker: Claude calls (your Claude Code through the Proxa Connector, or an API key) and reading one
// job page the user linked. No job-site browsing, no form filling, no messages: Proxa never acts on a site for you.
const get = async k => (await chrome.storage.local.get(k))[k];

// Only the Proxa web app may call the page ops, and only these (security review S1, 2026-12-20).
export const APP_ORIGINS = ['http://localhost:8080/', 'https://vrajesh-works.github.io/proxa/'];
const PAGE_OPS = new Set(['ping', 'claude', 'fetchJD', 'notify']);
const fromApp = sender => !!sender?.url && APP_ORIGINS.some(o => sender.url.startsWith(o));

chrome.action.onClicked.addListener(tab => chrome.sidePanel.open({ windowId: tab.windowId }));
chrome.sidePanel.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

// ---- AI providers ----
// 'claude-code': the user's own, unmodified Claude Code via the local Proxa Connector (their Claude plan).
// 'api-key': an Anthropic API key stored only in this extension.
const HOST = 'com.proxa.connector';
const native = (op, payload = {}) => new Promise((res, rej) => {
  chrome.runtime.sendNativeMessage(HOST, { op, payload }, r => {
    if (chrome.runtime.lastError) return rej(new Error('Proxa Connector not installed. Run proxa-connector/install.ps1 (Windows) or install.sh (Mac), then restart Chrome.'));
    r?.ok ? res(r.data) : rej(new Error(r?.error || 'Connector error'));
  });
});
async function providerStatus() {
  const provider = (await get('provider')) || 'claude-code';
  const hasKey = !!(await get('apiKey'));
  let cc = { connector: false };
  try { cc = { connector: true, ...(await native('status')) }; } catch (e) { cc.error = e.message; }
  const ready = provider === 'api-key' ? hasKey : !!(cc.installed && cc.loggedIn);
  return { provider, ready, hasKey, claudeCode: cc, model: (await get('ccModel')) || 'sonnet' };
}
let statusCache = null, statusAt = 0;
async function cachedStatus(force) {
  if (!force && statusCache && Date.now() - statusAt < 60000) return statusCache;
  statusCache = await providerStatus(); statusAt = Date.now(); return statusCache;
}

async function claude(body) {
  const provider = (await get('provider')) || 'claude-code';
  if (provider === 'claude-code') {
    const r = await native('ask', { system: body.system, user: body.messages?.[0]?.content || '', model: (await get('ccModel')) || 'sonnet' });
    return { text: r.text };
  }
  const key = await get('apiKey');
  if (!key) throw new Error('No API key in the Proxa extension. Open the Proxa side panel and add one.');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || `Claude error ${r.status}`);
  return { text: j.content.map(c => c.text || '').join('') };
}

// Runs inside the job page: returns its visible job text. Reads only; never clicks or types.
function pageText() {
  const known = document.querySelector('#jobDescriptionText, .show-more-less-html__markup, .jobs-description__content, [data-automation-id="jobPostingDescription"], #content .job__description, .posting-page, ._descriptionText_oj0x8_198');
  if (known && known.innerText.length > 200) return { title: document.title, text: known.innerText.replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000) };
  const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => { try { return JSON.parse(s.textContent); } catch { return null; } })
    .flatMap(x => (Array.isArray(x) ? x : x?.['@graph'] || [x])).find(x => x?.['@type'] === 'JobPosting');
  const el = document.querySelector('main, article, [role=main]') || document.body;
  const text = ld?.description ? new DOMParser().parseFromString(ld.description, 'text/html').body.innerText : el.innerText;
  return { title: ld?.title || document.title, text: (text || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000) };
}

// Opens the link the user pasted in a background tab, reads it, closes the tab.
async function fetchJD({ url }) {
  let u; try { u = new URL(url); } catch { throw new Error('Enter a full http(s) link'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Enter a full http(s) link');
  const tab = await chrome.tabs.create({ url: u.href, active: false });
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => { chrome.tabs.onUpdated.removeListener(l); rej(new Error('Page took too long to load')); }, 30000);
      const l = (id, info) => { if (id === tab.id && info.status === 'complete') { clearTimeout(t); chrome.tabs.onUpdated.removeListener(l); res(); } };
      chrome.tabs.onUpdated.addListener(l);
    });
    await new Promise(r => setTimeout(r, 1500));   // let client-rendered pages settle
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageText });
    if (!result?.text || result.text.length < 200) throw new Error('Could not read a job description (login wall?). Paste it instead.');
    return result;
  } finally { chrome.tabs.remove(tab.id).catch(() => {}); }
}

const ops = {
  ping: async () => { const s = await cachedStatus(); return { version: chrome.runtime.getManifest().version, ready: s.ready, provider: s.provider, account: s.claudeCode.email || '', plan: s.claudeCode.plan || '' }; },
  claude, fetchJD,
  notify: async ({ title, message }) => chrome.notifications.create({ type: 'basic', iconUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', title: String(title).slice(0, 60), message: String(message).slice(0, 200) }),
  // Side panel only:
  status: () => cachedStatus(true),
  setProvider: async ({ provider, model }) => { if (!['claude-code', 'api-key'].includes(provider)) throw new Error('Unknown provider'); await chrome.storage.local.set({ provider, ...(model ? { ccModel: model } : {}) }); return cachedStatus(true); },
  claudeLogin: () => native('login'),
  setKey: async ({ key }) => { await chrome.storage.local.set({ apiKey: key }); statusCache = null; return true; },
};
chrome.runtime.onMessage.addListener((m, sender, send) => {
  if (!ops[m?.op]) return false;
  // From a tab: only the Proxa app's content script, only page ops. Without a tab: the extension's own side panel.
  if (sender.tab ? !(fromApp(sender) && PAGE_OPS.has(m.op)) : sender.id !== chrome.runtime.id) { send({ ok: false, error: 'Not allowed' }); return false; }
  ops[m.op](m.payload || {}, sender).then(data => send({ ok: true, data })).catch(e => send({ ok: false, error: String(e.message || e) }));
  return true;
});
