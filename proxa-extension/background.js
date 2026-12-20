// Proxa service worker: Claude calls, job page reading, job search on platforms, routine alarms.
import { searchLinkedIn, linkedInDetail, filterPlatform, greenhouseDetail, agoToMs } from './finder.js';
import { createAgentHost, buildAgentRun } from './agent.js';
const APP_URL = 'http://localhost:8080/app/#/routines'; // change to the hosted URL when deployed
const get = async k => (await chrome.storage.local.get(k))[k];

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

function pageText() {
  const known = document.querySelector('#jobDescriptionText, .show-more-less-html__markup, .jobs-description__content, [data-automation-id="jobPostingDescription"], #content .job__description, .posting-page, ._descriptionText_oj0x8_198');
  if (known && known.innerText.length > 200) return { title: document.title, text: known.innerText.replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000) };
  const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => { try { return JSON.parse(s.textContent); } catch { return null; } })
    .flatMap(x => (Array.isArray(x) ? x : x?.['@graph'] || [x])).find(x => x?.['@type'] === 'JobPosting');
  const el = document.querySelector('main, article, [role=main]') || document.body;
  let text = ld?.description ? new DOMParser().parseFromString(ld.description, 'text/html').body.innerText : el.innerText;
  return { title: ld?.title || document.title, text: (text || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000) };
}

async function fetchJD({ url }) {
  if (!/^https?:\/\//i.test(url || '')) throw new Error('Enter a full http(s) link');
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => { chrome.tabs.onUpdated.removeListener(l); rej(new Error('Page took too long to load')); }, 30000);
      const l = (id, info) => { if (id === tab.id && info.status === 'complete') { clearTimeout(t); chrome.tabs.onUpdated.removeListener(l); res(); } };
      chrome.tabs.onUpdated.addListener(l);
    });
    await new Promise(r => setTimeout(r, 1500)); // let client-rendered pages settle
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageText });
    if (!result?.text || result.text.length < 200) throw new Error('Could not read a job description (login wall?). Paste it instead.');
    return result;
  } finally { chrome.tabs.remove(tab.id).catch(() => {}); }
}

// ---------- Job search on platforms ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
function waitLoad(tabId, ms = 30000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => { chrome.tabs.onUpdated.removeListener(l); rej(new Error('Page took too long to load')); }, ms);
    const l = (id, info) => { if (id === tabId && info.status === 'complete') { clearTimeout(t); chrome.tabs.onUpdated.removeListener(l); res(); } };
    chrome.tabs.onUpdated.addListener(l);
  });
}
// Opens one background tab, visits each url, runs fn in the page, closes the tab.
async function withTab(urls, fn, { world = 'ISOLATED', settle = 1800, label = 'site' } = {}) {
  const tab = await chrome.tabs.create({ url: urls[0], active: false });
  let keep = false; const out = [];
  try {
    for (let i = 0; i < urls.length; i++) {
      if (i) { await sleep(1500 + Math.random() * 1500); await chrome.tabs.update(tab.id, { url: urls[i] }); }
      await waitLoad(tab.id); await sleep(settle);
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: fn, world });
      if (result?.captcha) {
        keep = true;
        await chrome.tabs.update(tab.id, { active: true }); const t = await chrome.tabs.get(tab.id); await chrome.windows.update(t.windowId, { focused: true });
        chrome.notifications.create({ type: 'basic', iconUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', title: 'Proxa needs you', message: `${label} is asking for a quick check. Solve it in the open tab, then search again.` });
        throw new Error(`${label} asked for a human check. Solve it in the tab Proxa opened, then search again.`);
      }
      out.push(result);
      if (result?.cards && !result.cards.length) break;
    }
    return out;
  } finally { if (!keep) chrome.tabs.remove(tab.id).catch(() => {}); }
}
// Runs inside an Indeed results page (MAIN world, to read Indeed's own job data).
function indeedCards() {
  const txt = (document.title + ' ' + (document.body?.innerText || '').slice(0, 600));
  const out = [];
  const mos = window.mosaic?.providerData?.['mosaic-provider-jobcards']?.metaData?.mosaicProviderJobCardsModel?.results || [];
  for (const r of mos) out.push({ nid: r.jobkey, title: r.displayTitle || r.title, company: r.company, location: r.formattedLocation, ago: r.formattedRelativeTime, pub: r.pubDate || 0 });
  if (!out.length) for (const a of document.querySelectorAll('[data-jk]')) {
    const c = a.closest('.job_seen_beacon, li') || a; const q = s => c.querySelector(s)?.innerText?.trim() || '';
    out.push({ nid: a.dataset.jk, title: q('h2.jobTitle span[title]') || q('h2'), company: q('[data-testid="company-name"]'), location: q('[data-testid="text-location"]'), ago: q('[data-testid="myJobsStateDate"]') });
  }
  return { captcha: !out.length && /captcha|verify you are human|additional verification|just a moment/i.test(txt), cards: out };
}
// Runs inside a Google Jobs results page.
function googleCards() {
  const out = [], seen = new Set();
  for (const e of document.querySelectorAll('[data-share-url]')) {
    const url = e.getAttribute('data-share-url'); const nid = (url.match(/htidocid=([^&#]+)/) || [])[1]; if (!nid || seen.has(nid)) continue; seen.add(nid);
    const lines = e.innerText.split('\n').map(s => s.trim()).filter(Boolean); let i = lines[0] && lines[0].length <= 2 ? 1 : 0;
    const [location, via] = (lines[i + 2] || '').split(/\s*•\s*via\s*/);
    out.push({ nid, url, title: lines[i], company: lines[i + 1], location: (location || '').trim(), via: (via || '').trim(), ago: lines.find(l => /\bago$/i.test(l)) || '' });
  }
  const t = (document.body?.innerText || '').slice(0, 800);
  return { captcha: !out.length && (/unusual traffic|not a robot/i.test(t) || /\/sorry\//.test(location.href)), cards: out };
}
// Reads the open Google job's full description and its apply link.
async function googleDetail() {
  const vis = el => el && el.offsetParent !== null;
  const more = [...document.querySelectorAll('[role=button], button, span, div')].find(b => vis(b) && /^show full description$/i.test((b.innerText || '').trim()));
  if (more) { more.click(); await new Promise(r => setTimeout(r, 900)); }
  const t = document.body.innerText; const i = t.indexOf('Job description'); const j = i >= 0 ? t.indexOf('Report this listing', i) : -1;
  const apply = [...document.querySelectorAll('a')].find(a => vis(a) && /^apply on /i.test((a.innerText || '').trim()));
  return { text: i >= 0 ? t.slice(i + 15, j > i ? j : i + 15000).replace(/Show (full|less) description/g, '').trim() : '', url: apply?.href || '' };
}
function indeedDetail() {
  const pane = document.querySelector('#jobsearch-ViewjobPaneWrapper, .jobsearch-RightPane') || document.body;
  const d = document.querySelector('#jobDescriptionText');
  let text = d ? d.innerText : '';
  if (!text) { const t = pane.innerText; const i = t.indexOf('Full job description'); if (i >= 0) text = t.slice(i + 20); }
  const apply = [...pane.querySelectorAll('a')].find(a => /apply on company site/i.test(a.innerText || '') && !/secure\.indeed\.com\/auth/.test(a.href));
  return { text: text.trim().slice(0, 20000), url: apply?.href || '', captcha: !text && /captcha|verify you are human|just a moment/i.test(document.title + document.body.innerText.slice(0, 500)) };
}

const daysFor = h => (h <= 24 ? 1 : h <= 72 ? 3 : h <= 168 ? 7 : 14);
async function findPlatform({ site, opts = {}, pages = 2 }) {
  pages = Math.max(1, Math.min(5, Number(pages) || 2));
  const q = encodeURIComponent(opts.keywords || 'software engineer'), l = encodeURIComponent(opts.location || 'United States');
  let cards = [];
  if (site === 'linkedin') cards = await searchLinkedIn(opts, pages);
  else if (site === 'indeed') {
    const urls = Array.from({ length: pages }, (_, p) => `https://www.indeed.com/jobs?q=${q}&l=${l}&fromage=${daysFor(opts.hours || 72)}&sort=date${p ? `&start=${p * 10}` : ''}`);
    const res = await withTab(urls, indeedCards, { world: 'MAIN', label: 'Indeed' });
    cards = res.flatMap(r => r.cards).map(c => ({ source: 'indeed', id: `in:${c.nid}`, nid: c.nid, title: c.title, company: c.company, location: c.location, url: `https://www.indeed.com/viewjob?jk=${c.nid}`, posted: /just|today/i.test(c.ago || '') ? Date.now() : (agoToMs(c.ago) || c.pub || 0) }));
  } else if (site === 'google') {
    const res = await withTab([`https://www.google.com/search?q=${q}+jobs+${l}&udm=8`], googleCards, { label: 'Google' });
    cards = res.flatMap(r => r.cards).map(c => ({ source: 'google', id: `go:${c.nid}`, nid: c.nid, title: c.title, company: c.company, location: c.location, via: c.via, url: c.url, posted: agoToMs(c.ago) }));
  } else throw new Error('Unknown site');
  return filterPlatform(cards, opts);
}

async function jobDetail({ source, nid, url, board, token }) {
  if (source === 'linkedin' && nid) { try { const t = await linkedInDetail(nid); if (t.length > 200) return { text: t }; } catch {} }
  if (board === 'greenhouse' && token && nid) return { text: await greenhouseDetail({ token, nid }) };
  if (source === 'indeed' && nid) { const [r] = await withTab([`https://www.indeed.com/jobs?q=${encodeURIComponent(arguments[0].title || '')}&vjk=${nid}`], indeedDetail, { label: 'Indeed', settle: 3500 }); if (r.text) return r; }
  if (source === 'google' && url) { const [r] = await withTab([url], googleDetail, { label: 'Google', settle: 1500 }); if (r.text) return r; }
  return fetchJD({ url });
}


// ---------- AI browser agent ----------
// Claude Code (through the Proxa Connector) drives Chrome with the tools in agent.js. A native port stays open
// while a run is active: the connector sends tool calls and live progress, the extension answers.
const notifyUser = (title, message) => chrome.notifications.create({ type: 'basic', iconUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', title, message });
function emitAgent(run, ev) {
  ev.t = Date.now(); run.log.push(ev); if (run.log.length > 500) run.log.shift();
  if (run.appTab) chrome.tabs.sendMessage(run.appTab, { event: 'agent', data: { runId: run.runId, ...ev } }).catch(() => {});
}
const agentHost = createAgentHost({ emit: emitAgent, notify: notifyUser });
let hostPort = null, portReq = 0;
const portWait = new Map();
function getPort() {
  if (hostPort) return hostPort;
  hostPort = chrome.runtime.connectNative(HOST);
  hostPort.onMessage.addListener(onHostMessage);
  hostPort.onDisconnect.addListener(() => {
    const err = chrome.runtime.lastError?.message || 'Proxa Connector closed';
    hostPort = null;
    for (const f of portWait.values()) f({ ok: false, error: /not found|forbidden/i.test(err) ? 'Proxa Connector not installed. Run proxa-connector/install.ps1, then restart Chrome.' : err });
    portWait.clear();
    for (const r of agentHost.runs.values()) if (!r.ended) finishRun(r, 'The Proxa Connector stopped: ' + err);
  });
  return hostPort;
}
const portCall = (op, payload) => new Promise((res, rej) => {
  const id = ++portReq; portWait.set(id, r => (r.ok ? res(r.data) : rej(new Error(r.error || 'Connector error'))));
  getPort().postMessage({ id, op, payload });
});
async function onHostMessage(m) {
  if (m.id && portWait.has(m.id)) { portWait.get(m.id)(m); portWait.delete(m.id); return; }
  const run = agentHost.runs.get(m.runId);
  if (m.event === 'tool') {
    let reply;
    try { reply = { ok: true, data: await agentHost.runTool(m.runId, m.name, m.args) }; }
    catch (e) { reply = { ok: false, error: String(e.message || e) }; if (run) emitAgent(run, { kind: 'toolError', name: m.name, text: reply.error }); }
    hostPort?.postMessage({ op: 'toolResult', payload: { tcid: m.tcid, ...reply } });
  } else if (m.event === 'agent' && run) {
    const { event, runId, ...ev } = m;
    if (ev.kind === 'done') finishRun(run, ev.error || '');
    else if (ev.kind !== 'task' || /notification|complete|end/.test(ev.subtype || '')) {
      if (!(ev.kind === 'agentResult' && /^Async agent launched/i.test(ev.text || ''))) emitAgent(run, ev);
    }
  }
}
function finishRun(run, error) {
  if (run.ended) return;
  agentHost.endRun(run.runId);
  emitAgent(run, { kind: 'done', error, saved: run.saved.length, ms: Date.now() - run.started });
  if (!error) notifyUser('Proxa search finished', `${run.saved.length} job${run.saved.length === 1 ? '' : 's'} found.`);
  if (![...agentHost.runs.values()].some(r => !r.ended)) setTimeout(() => { if (![...agentHost.runs.values()].some(r => !r.ended) && hostPort) { hostPort.disconnect(); hostPort = null; } }, 3000);
}
async function agentStart({ opts = {}, sites = [], pages = 3, model = 'sonnet', subModel = 'sonnet' }, sender) {
  const provider = (await get('provider')) || 'claude-code';
  if (provider !== 'claude-code') throw new Error('The AI browser agent runs on Claude Code. In the Proxa side panel, choose "Claude plan".');
  sites = sites.filter(s => ['linkedin', 'indeed', 'google'].includes(s));
  if (!sites.length) throw new Error('Pick at least one site for the agent');
  if ([...agentHost.runs.values()].some(r => !r.ended)) throw new Error('A search is already running. Stop it first.');
  for (const [id, r] of agentHost.runs) if (r.ended) agentHost.runs.delete(id);
  const runId = Math.random().toString(36).slice(2, 12);
  const run = agentHost.newRun(runId, { appTab: sender?.tab?.id, opts });
  run.sites = sites; run.pages = pages;
  emitAgent(run, { kind: 'starting', sites, pages });
  try { await portCall('agentRun', { ...buildAgentRun(opts, sites, Math.max(1, Math.min(10, Number(pages) || 3)), subModel), model, runId }); }
  catch (e) { finishRun(run, e.message); throw e; }
  return { runId };
}
async function agentStop({ runId }) {
  const run = agentHost.runs.get(runId); if (!run || run.ended) return { stopped: false };
  try { await portCall('agentStop', { runId }); } catch {}
  finishRun(run, 'Stopped');
  return { stopped: true };
}
async function agentStatus(_, sender) {
  const run = [...agentHost.runs.values()].pop(); if (!run) return null;
  if (sender?.tab?.id) run.appTab = sender.tab.id;     // send live updates to the tab that asked
  return { runId: run.runId, running: !run.ended, started: run.started, sites: run.sites, pages: run.pages, log: run.log.slice(-200), saved: run.saved };
}
async function setRoutines({ routines }) {
  const all = await chrome.alarms.getAll();
  await Promise.all(all.filter(a => a.name.startsWith('routine:')).map(a => chrome.alarms.clear(a.name)));
  for (const r of routines || []) {
    const [h, m] = r.time.split(':').map(Number);
    const when = new Date(); when.setHours(h, m, 0, 0);
    if (when <= Date.now()) when.setDate(when.getDate() + 1);
    chrome.alarms.create('routine:' + r.id, { when: +when, periodInMinutes: 1440 });
  }
  await chrome.storage.local.set({ routines });
  return { count: (routines || []).length };
}

async function openAppAndRun() {
  const tabs = await chrome.tabs.query({});
  let tab = tabs.find(t => t.url && /\/app\//.test(t.url) && /localhost|127\.0\.0\.1|proxa\.app/.test(t.url));
  if (!tab) { tab = await chrome.tabs.create({ url: APP_URL, active: false }); await new Promise(r => setTimeout(r, 3000)); }
  chrome.tabs.sendMessage(tab.id, { event: 'run-routines' }).catch(() => {});
}

chrome.alarms.onAlarm.addListener(a => { if (a.name.startsWith('routine:')) openAppAndRun(); });
chrome.runtime.onStartup.addListener(async () => { /* catch up: if a routine time passed while Chrome was closed, run once */
  const last = await get('lastRun'); const rs = await get('routines');
  if (rs?.length && (!last || Date.now() - last > 864e5)) { await chrome.storage.local.set({ lastRun: Date.now() }); openAppAndRun(); }
});

const ops = {
  ping: async () => { const s = await cachedStatus(); return { version: chrome.runtime.getManifest().version, hasKey: s.ready, ready: s.ready, provider: s.provider, account: s.claudeCode.email || '', plan: s.claudeCode.plan || '' }; },
  status: () => cachedStatus(true),
  setProvider: async ({ provider, model }) => { if (!['claude-code', 'api-key'].includes(provider)) throw new Error('Unknown provider'); await chrome.storage.local.set({ provider, ...(model ? { ccModel: model } : {}) }); return cachedStatus(true); },
  claudeLogin: () => native('login'),
  claude, fetchJD, findPlatform, jobDetail, agentStart, agentStop, agentStatus, 'routines:set': setRoutines,
  notify: async ({ title, message }) => chrome.notifications.create({ type: 'basic', iconUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', title: String(title).slice(0, 60), message: String(message).slice(0, 200) }),
  setKey: async ({ key }) => { await chrome.storage.local.set({ apiKey: key }); statusCache = null; return true; },
};
chrome.runtime.onMessage.addListener((m, sender, send) => {
  if (!ops[m?.op]) return false;
  // Page-originated ops must come from our content script on the web app; setKey only from the side panel.
  if (['setKey', 'setProvider', 'claudeLogin', 'status'].includes(m.op) && sender.tab) return false;
  ops[m.op](m.payload || {}, sender).then(data => send({ ok: true, data })).catch(e => send({ ok: false, error: String(e.message || e) }));
  return true;
});
