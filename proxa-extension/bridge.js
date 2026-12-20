// Content script on the Proxa web app: relays page messages to the extension. Only a fixed set of ops is allowed.
const OPS = new Set(['ping', 'claude', 'fetchJD', 'findPlatform', 'jobDetail', 'agentStart', 'agentStop', 'agentStatus', 'routines:set', 'notify']);
window.addEventListener('message', async e => {
  if (e.source !== window || e.data?.proxa !== 'ext-req') return;
  const { id, op, payload } = e.data;
  const reply = r => window.postMessage({ proxa: 'ext-res', id, ...r }, location.origin);
  if (op === 'here') return reply({ ok: true, data: true });
  if (!OPS.has(op)) return reply({ ok: false, error: 'Unknown operation' });
  try {
    const r = await chrome.runtime.sendMessage({ op, payload });
    reply(r?.ok ? { ok: true, data: r.data } : { ok: false, error: r?.error || 'No response' });
  } catch (err) { reply({ ok: false, error: String(err.message || err) }); }
});
chrome.runtime.onMessage.addListener(m => {
  if (m?.event) window.postMessage({ proxa: 'ext-event', name: m.event, data: m.data }, location.origin);
});
