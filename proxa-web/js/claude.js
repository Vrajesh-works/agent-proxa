import { getSettings } from './db.js';
import * as bridge from './bridge.js';

let extInfo; // result of ping, cached
export async function connection() {
  extInfo = await bridge.detect();
  const s = await getSettings();
  return { extension: !!extInfo, extensionKey: !!extInfo?.ready, localKey: !!s.apiKey, provider: extInfo?.provider, account: extInfo?.account, plan: extInfo?.plan };
}

// Ask Claude. Prefers the extension's stored key; falls back to a key kept in this browser.
export async function ask({ system, user, max_tokens = 4096 }) {
  const s = await getSettings();
  const body = { model: s.model, max_tokens, system, messages: [{ role: 'user', content: user }] };
  if (extInfo === undefined) extInfo = await bridge.detect();
  if (extInfo?.ready) return (await bridge.call('claude', body, 600000)).text;
  if (!s.apiKey) throw new Error(extInfo ? 'Claude is not connected. Open the Proxa extension side panel and sign in with your Claude plan.' : 'Install the Proxa extension and sign in with your Claude plan (or add an API key in Settings).');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': s.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || `Claude error ${r.status}`);
  return j.content.map(c => c.text || '').join('');
}

export async function fetchJobPage(url) {
  if (extInfo === undefined) extInfo = await bridge.detect();
  if (!extInfo) throw new Error('Install the Proxa extension to read job links, or paste the description.');
  return bridge.call('fetchJD', { url }, 60000);
}
