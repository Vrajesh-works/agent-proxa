// Proxa service worker: Claude calls (your Claude Code through the Proxa Connector, or an API key), and holding the
// approved handoffs the side panel fills forms from (C6c). It reads no pages and never submits, applies or sends.
const get = async k => (await chrome.storage.local.get(k))[k];

// Only the Proxa web app may call the page ops, and only these (security review S1, 2026-12-20).
// localhost:8080 stays on purpose: the README's local run and the stranger run use it (unpacked extension, not a store build).
export const APP_ORIGINS = [['http://localhost:8080', '/'], ['https://proxafor.me', '/'], ['https://vrajesh-works.github.io', '/agent-proxa/']];
export const PAGE_OPS = new Set(['ping', 'claude', 'handoff', 'unstage']);
// Job sites the side panel may fill, as optional host permissions the user grants in Chrome's prompt (manifest.json).
export const ATS = ['https://boards.greenhouse.io/*', 'https://job-boards.greenhouse.io/*', 'https://jobs.lever.co/*', 'https://jobs.ashbyhq.com/*'];
export const MAX_PDF = 2 * 1024 * 1024;
const DAY = 24 * 3600e3;
export const fromApp = sender => { try { const u = new URL(sender.url); return APP_ORIGINS.some(([o, p]) => u.origin === o && u.pathname.startsWith(p)); } catch { return false; } };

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

// The page's request is rebuilt from known fields with a capped size, never forwarded as is (security review S7).
async function claude(req) {
  const body = { model: String(req.model || 'claude-sonnet-5-5'), max_tokens: Math.min(Number(req.max_tokens) || 4000, 8000), system: String(req.system || ''), messages: [{ role: 'user', content: String(req.messages?.[0]?.content || '') }] };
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

// ---- Autofill handoffs (C6c) ----
// The app sends one record per approved job (core/handoff.js). Rebuilt from known fields with caps, like claude() (S7).
export function handoffError(r, now = Date.now()) {
  if (!r || typeof r !== 'object' || typeof r.jobId !== 'string' || !r.jobId) return 'no job';
  if (!Number.isFinite(r.validUntil) || r.validUntil <= now) return 'expired';
  if (r.validUntil > now + DAY) return 'too long';
  const b = r.pdf?.base64;
  if (typeof b !== 'string' || !b.startsWith('JVBERi0')) return 'not a PDF';   // "%PDF-" in base64
  if (b.length * 3 / 4 > MAX_PDF) return 'too large';
  return '';
}
// The PDF must match the SHA-256 it came with, recomputed here, not taken from the page (security review of 2ad199a).
export async function pdfIntact(pdf) {
  try {
    const bytes = Uint8Array.from(atob(pdf.base64), c => c.charCodeAt(0));
    const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
    return typeof pdf.sha256 === 'string' && hex === pdf.sha256;
  } catch { return false; }
}
const cap = (v, n = 300) => String(v ?? '').slice(0, n);
const FIELDS = ['firstName', 'lastName', 'fullName', 'email', 'phone', 'location', 'linkedin', 'github', 'website'];
const onAts = u => { try { const x = new URL(u); return x.protocol === 'https:' && ATS.some(p => x.origin === new URL(p.replace('*', '')).origin); } catch { return false; } };
const live = (fills, now = Date.now()) => Object.fromEntries(Object.entries(fills || {}).filter(([, r]) => r?.validUntil > now));
async function handoff(r) {
  const err = handoffError(r);
  if (err) throw new Error(`Handoff refused: ${err}`);
  if (!(await pdfIntact(r.pdf))) throw new Error('Handoff refused: the PDF does not match its SHA-256');
  const rec = {
    jobId: cap(r.jobId, 200), company: cap(r.company, 120), title: cap(r.title, 200), formUrl: onAts(r.formUrl) ? cap(r.formUrl, 500) : '',
    fields: Object.fromEntries(FIELDS.map(k => [k, cap(r.fields?.[k])])), resumeHash: cap(r.resumeHash, 64), validUntil: r.validUntil,
    pdf: { name: cap(r.pdf.name, 120).replace(/[^\w .()-]/g, '') || 'resume.pdf', base64: r.pdf.base64, sha256: cap(r.pdf.sha256, 64) }, at: Date.now(),
  };
  const fills = live(await get('fills'));
  fills[rec.jobId] = rec;
  await chrome.storage.local.set({ fills });
  return { staged: Object.keys(fills).length };
}
async function unstage({ jobId, all }) {
  const fills = all ? {} : live(await get('fills'));
  delete fills[String(jobId)];
  await chrome.storage.local.set({ fills });
  return true;
}

const ops = {
  ping: async () => { const s = await cachedStatus(); return { version: chrome.runtime.getManifest().version, ready: s.ready, provider: s.provider, account: s.claudeCode.email || '', plan: s.claudeCode.plan || '' }; },
  claude,
  handoff,
  unstage,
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
