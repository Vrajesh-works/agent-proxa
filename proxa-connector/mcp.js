#!/usr/bin/env node
// Proxa browser tools: an MCP server (stdio) that Claude Code loads for an agent run.
// Every tool call is relayed to the Proxa Connector (host.js) over a local socket, which hands it to the
// Proxa extension. The extension runs it in the user's own Chrome tabs and sends the result back.
const net = require('net');
const readline = require('readline');

const PORT = Number(process.env.PROXA_PORT), TOKEN = process.env.PROXA_TOKEN;
const tab = { type: 'number', description: 'Tab id returned by tab_open' };
const ref = { type: 'string', description: 'Element ref from snapshot, e.g. "e12"' };
const TOOLS = [
  { name: 'tab_open', description: 'Open a new background tab in the user\'s Chrome at a URL. Returns the tab id, title and URL. Use one tab per agent and reuse it.', inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
  { name: 'navigate', description: 'Load a URL in an existing tab (for example the next results page). Returns the new title and URL.', inputSchema: { type: 'object', properties: { tab, url: { type: 'string' } }, required: ['tab', 'url'] } },
  { name: 'snapshot', description: 'See the page: title, URL, headings, text and clickable/typeable elements with refs. Pass find to list only elements whose text contains it (e.g. "Next", "Page 2", "See more jobs"). Use before click or type.', inputSchema: { type: 'object', properties: { tab, find: { type: 'string', description: 'Optional text filter' } }, required: ['tab'] } },
  { name: 'click', description: 'Click an element by ref (a link, button, job card, page number). Waits for the page to settle and returns the new URL.', inputSchema: { type: 'object', properties: { tab, ref }, required: ['tab', 'ref'] } },
  { name: 'type', description: 'Type text into an input by ref. Set submit to press Enter after typing.', inputSchema: { type: 'object', properties: { tab, ref, text: { type: 'string' }, submit: { type: 'boolean' } }, required: ['tab', 'ref', 'text'] } },
  { name: 'scroll', description: 'Scroll the page down (or a scrollable list, by ref) to load more results.', inputSchema: { type: 'object', properties: { tab, ref, pages: { type: 'number', description: 'Screens to scroll, default 2' } }, required: ['tab'] } },
  { name: 'read_jobs', description: 'Read the job listings visible on the current results page as a list: index, ref, title, company, location, posted, url. Also says if a captcha or sign-in wall is showing.', inputSchema: { type: 'object', properties: { tab }, required: ['tab'] } },
  { name: 'read_job', description: 'Open one job from the results (by ref from read_jobs) and read its full description and apply link.', inputSchema: { type: 'object', properties: { tab, ref }, required: ['tab', 'ref'] } },
  { name: 'read_text', description: 'Read the visible text of the page, or of one element by ref.', inputSchema: { type: 'object', properties: { tab, ref }, required: ['tab'] } },
  { name: 'save_jobs', description: 'Send matching jobs to the user\'s Proxa list. Call it after each results page with the jobs that fit. Each job: title, company, location, url, posted (e.g. "2 days ago"), source, and optional description and note (why it fits or what to watch).', inputSchema: { type: 'object', properties: { jobs: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, company: { type: 'string' }, location: { type: 'string' }, url: { type: 'string' }, posted: { type: 'string' }, source: { type: 'string' }, description: { type: 'string' }, note: { type: 'string' } }, required: ['title', 'company', 'url'] } } }, required: ['jobs'] } },
  { name: 'ask_user', description: 'Bring the tab to the front and ask the user to do something only a person can do (captcha, sign-in). Waits until the page changes or up to 3 minutes.', inputSchema: { type: 'object', properties: { tab, message: { type: 'string' } }, required: ['tab', 'message'] } },
  { name: 'wait', description: 'Wait a few seconds (max 10) for a slow page.', inputSchema: { type: 'object', properties: { seconds: { type: 'number' } }, required: ['seconds'] } },
  { name: 'tab_close', description: 'Close a tab you opened when you are done with it.', inputSchema: { type: 'object', properties: { tab }, required: ['tab'] } },
];

// ---- socket to the connector ----
let sock, sbuf = '', cid = 0;
const waiting = new Map();
function connect() {
  return new Promise((res, rej) => {
    sock = net.connect(PORT, '127.0.0.1', () => { sock.write(JSON.stringify({ hello: TOKEN }) + '\n'); res(); });
    sock.on('error', rej);
    sock.on('data', d => {
      sbuf += d; let i;
      while ((i = sbuf.indexOf('\n')) >= 0) {
        const line = sbuf.slice(0, i); sbuf = sbuf.slice(i + 1);
        try { const m = JSON.parse(line); waiting.get(m.cid)?.(m); waiting.delete(m.cid); } catch {}
      }
    });
    sock.on('close', () => { for (const f of waiting.values()) f({ ok: false, error: 'Proxa Connector closed' }); waiting.clear(); });
  });
}
const relay = (name, args) => new Promise(res => {
  const id = ++cid; waiting.set(id, res);
  sock.write(JSON.stringify({ cid: id, name, args }) + '\n');
});

// ---- MCP stdio (newline-delimited JSON-RPC) ----
const out = o => process.stdout.write(JSON.stringify(o) + '\n');
const ready = connect().catch(e => { process.stderr.write('proxa mcp: ' + e.message + '\n'); });
readline.createInterface({ input: process.stdin }).on('line', async line => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.method === 'initialize') return out({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'proxa', version: '0.4.0' } } });
  if (m.method === 'tools/list') return out({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } });
  if (m.method === 'tools/call') {
    await ready;
    const r = sock && !sock.destroyed ? await relay(m.params.name, m.params.arguments || {}) : { ok: false, error: 'Proxa Connector is not running' };
    const text = r.ok ? (typeof r.data === 'string' ? r.data : JSON.stringify(r.data)) : `Error: ${r.error}`;
    return out({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text }], isError: !r.ok } });
  }
  if (m.id != null) out({ jsonrpc: '2.0', id: m.id, result: {} });
});
