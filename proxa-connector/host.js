#!/usr/bin/env node
// Proxa Connector: Chrome native messaging host that runs the user's own, unmodified Claude Code.
// Proxa never sees or stores Claude credentials; sign-in happens in Anthropic's own flow (`claude auth login`).
const { spawn, execFileSync } = require('child_process');
const net = require('net');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '0.4.0';
const WORK = path.join(os.tmpdir(), 'proxa-connector');
fs.mkdirSync(WORK, { recursive: true });
const LOG = path.join(WORK, 'host.log');
const log = m => { try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${m}\n`); } catch {} };

function findClaude() {
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const candidates = [
    process.env.PROXA_CLAUDE_PATH,
    path.join(os.homedir(), '.local', 'bin', exe),
    path.join(os.homedir(), '.claude', 'local', exe),
    '/opt/homebrew/bin/claude', '/usr/local/bin/claude',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
    return out.split(/\r?\n/).find(Boolean) || null;
  } catch { return null; }
}

function run(bin, args, input, timeoutMs = 300000) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { cwd: WORK, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill(); reject(new Error('Claude Code timed out')); }, timeoutMs);
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('error', e => { clearTimeout(t); reject(e); });
    p.on('close', code => { clearTimeout(t); resolve({ code, out, err }); });
    if (input != null) p.stdin.end(input); else p.stdin.end();
  });
}

const MODELS = new Set(['sonnet', 'opus', 'haiku', 'fable']);

const ops = {
  async status() {
    const bin = findClaude();
    if (!bin) return { installed: false };
    const r = await run(bin, ['auth', 'status'], null, 30000);
    let s = {};
    try { s = JSON.parse(r.out); } catch {}
    return { installed: true, connector: VERSION, loggedIn: !!s.loggedIn, email: s.email || '', plan: s.subscriptionType || s.authMethod || '', org: s.orgName || '' };
  },
  async login() {
    const bin = findClaude();
    if (!bin) throw new Error('Claude Code is not installed');
    // Opens Anthropic's own sign-in in a visible terminal. Proxa never touches the credentials.
    if (process.platform === 'win32') spawn('cmd.exe', ['/c', 'start', '"Claude sign-in"', 'cmd', '/k', bin, 'auth', 'login'], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('osascript', ['-e', `tell application "Terminal" to do script "${bin} auth login"`], { detached: true, stdio: 'ignore' }).unref();
    else spawn('x-terminal-emulator', ['-e', bin, 'auth', 'login'], { detached: true, stdio: 'ignore' }).unref();
    return { started: true };
  },
  async ask({ system = '', user = '', model = 'sonnet' }) {
    const bin = findClaude();
    if (!bin) throw new Error('Claude Code is not installed. Install it from claude.com/claude-code, then sign in.');
    const sysFile = path.join(WORK, `sys-${process.pid}-${Date.now()}.txt`);
    fs.writeFileSync(sysFile, String(system));
    const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence',
      '--safe-mode', '--strict-mcp-config', '--disable-slash-commands', '--setting-sources', '',
      '--system-prompt-file', sysFile, '--model', MODELS.has(model) ? model : 'sonnet'];
    try {
      const r = await run(bin, args, String(user));
      let j;
      try { j = JSON.parse(r.out); } catch { throw new Error((r.err || r.out || 'Claude Code returned no output').slice(0, 400)); }
      if (j.is_error) {
        const msg = String(j.result || j.api_error_status || 'Claude Code error');
        if (/log ?in|auth|credential/i.test(msg)) throw new Error('Claude Code is not signed in. Click "Sign in to Claude" in Proxa.');
        throw new Error(msg.slice(0, 400));
      }
      return { text: j.result || '', usage: { input: j.usage?.input_tokens, output: j.usage?.output_tokens }, ms: j.duration_ms };
    } finally { fs.rmSync(sysFile, { force: true }); }
  },
};


// ---------- Browser agent runs ----------
// Claude Code drives the user's Chrome through Proxa's browser tools (mcp.js). It can start subagents
// (Claude Code's own Agent tool) that work in their own tabs at the same time.
const BROWSER_TOOLS = ['tab_open', 'navigate', 'snapshot', 'click', 'type', 'scroll', 'read_jobs', 'read_job', 'read_text', 'save_jobs', 'ask_user', 'wait', 'tab_close'].map(n => 'mcp__proxa__' + n);
const runs = new Map();          // runId -> { proc, server }
const toolWait = new Map();      // tcid -> socket reply fn
let tcid = 0;
const short = (v, n = 160) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > n ? s.slice(0, n) + '...' : s; };

function startToolServer(runId) {
  const token = crypto.randomBytes(16).toString('hex');
  const server = net.createServer(sock => {
    let buf = '', authed = false;
    sock.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (!authed) { authed = m.hello === token; if (!authed) sock.destroy(); continue; }
        const id = ++tcid;
        const timer = setTimeout(() => { toolWait.delete(id); sock.write(JSON.stringify({ cid: m.cid, ok: false, error: 'The browser did not answer in time' }) + '\n'); }, m.name === 'ask_user' ? 240000 : 120000);
        toolWait.set(id, r => { clearTimeout(timer); sock.write(JSON.stringify({ cid: m.cid, ...r }) + '\n'); });
        send({ event: 'tool', runId, tcid: id, name: m.name, args: m.args });
      }
    });
    sock.on('error', () => {});
  });
  return new Promise(res => server.listen(0, '127.0.0.1', () => res({ server, port: server.address().port, token })));
}

ops.toolResult = async ({ tcid: id, ok, data, error }) => { toolWait.get(id)?.({ ok, data, error }); toolWait.delete(id); return true; };

ops.agentRun = async ({ system = '', prompt = '', agents = {}, model = 'sonnet', runId: wanted }) => {
  const bin = findClaude();
  if (!bin) throw new Error('Claude Code is not installed. Install it from claude.com/claude-code, then sign in.');
  const runId = /^[a-z0-9]{6,24}$/.test(wanted || '') ? wanted : crypto.randomBytes(6).toString('hex');
  const dir = path.join(WORK, 'run-' + runId); fs.mkdirSync(dir, { recursive: true });
  const { server, port, token } = await startToolServer(runId);
  const env = { PROXA_PORT: String(port), PROXA_TOKEN: token };
  fs.writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify({ mcpServers: { proxa: { command: process.execPath, args: [path.join(__dirname, 'mcp.js')], env } } }));
  // Subagents only ever get the browser tools, whatever the request asked for.
  const ag = {};
  for (const [name, a] of Object.entries(agents)) ag[name] = { description: String(a.description || ''), prompt: String(a.prompt || ''), tools: BROWSER_TOOLS, model: MODELS.has(a.model) ? a.model : 'sonnet' };
  fs.writeFileSync(path.join(dir, 'agents.json'), JSON.stringify(ag));
  fs.writeFileSync(path.join(dir, 'system.txt'), String(system));
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--tools', 'Task',
    '--allowedTools', [...BROWSER_TOOLS, 'Agent', 'Task'].join(','), '--permission-mode', 'dontAsk',
    '--mcp-config', path.join(dir, 'mcp.json'), '--strict-mcp-config', '--agents', path.join(dir, 'agents.json'),
    '--setting-sources', '', '--no-session-persistence', '--disable-slash-commands',
    '--system-prompt-file', path.join(dir, 'system.txt'), '--model', MODELS.has(model) ? model : 'sonnet'];
  const proc = spawn(bin, args, { cwd: dir, windowsHide: true, env: { ...process.env, ...env, NO_COLOR: '1', MCP_TOOL_TIMEOUT: '300000' } });
  runs.set(runId, { proc, server });
  const ev = o => send({ event: 'agent', runId, ...o });
  const names = {};   // Agent tool_use id -> description
  let out = '', err = '', final = null;
  const killTimer = setTimeout(() => { ev({ kind: 'note', text: 'Stopped after 25 minutes' }); proc.kill(); }, 25 * 60000);
  proc.stdout.on('data', d => {
    out += d; let i;
    while ((i = out.indexOf('\n')) >= 0) {
      const line = out.slice(0, i); out = out.slice(i + 1);
      let m; try { m = JSON.parse(line); } catch { continue; }
      const who = m.parent_tool_use_id || 'main';
      if (m.type === 'system' && m.subtype === 'init') ev({ kind: 'start', model: m.model });
      else if (m.type === 'assistant') for (const c of m.message?.content || []) {
        if (c.type === 'text' && c.text.trim()) ev({ kind: 'text', agent: who, text: short(c.text, 400) });
        else if (c.type === 'tool_use' && (c.name === 'Agent' || c.name === 'Task')) { names[c.id] = c.input?.description || 'Helper'; ev({ kind: 'spawn', agent: c.id, name: names[c.id], task: short(c.input?.prompt, 300) }); }
        else if (c.type === 'tool_use') ev({ kind: 'tool', agent: who, name: c.name.replace('mcp__proxa__', ''), input: short(c.input) });
      }
      else if (m.type === 'user') for (const c of m.message?.content || []) {
        if (c.type === 'tool_result' && names[c.tool_use_id] && who === 'main') ev({ kind: 'agentResult', agent: c.tool_use_id, text: short(Array.isArray(c.content) ? c.content.map(x => x.text || '').join(' ') : c.content, 300) });
      }
      else if (m.type === 'system' && /task/.test(m.subtype || '')) ev({ kind: 'task', agent: m.tool_use_id || who, subtype: m.subtype, text: short(m.summary || m.status || m.description || '', 200) });
      else if (m.type === 'result') { final = m; ev({ kind: 'result', text: short(m.result || '', 1200), isError: !!m.is_error, ms: m.duration_ms, cost: m.total_cost_usd }); }
    }
  });
  proc.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
  proc.on('close', code => {
    clearTimeout(killTimer); server.close(); runs.delete(runId);
    const msg = final?.is_error ? String(final.result || 'Claude Code error') : code && !final ? (err.trim().split('\n').pop() || `Claude Code exited (${code})`) : '';
    ev({ kind: 'done', error: /log ?in|auth|credential/i.test(msg) ? 'Claude Code is not signed in. Click "Sign in to Claude" in Proxa.' : msg.slice(0, 400) });
    fs.rmSync(dir, { recursive: true, force: true });
  });
  proc.stdin.end(String(prompt));
  return { runId };
};

ops.agentStop = async ({ runId }) => {
  const r = runs.get(runId); if (!r) return { stopped: false };
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(r.proc.pid), '/T', '/F'], { windowsHide: true }); else r.proc.kill('SIGTERM');
  return { stopped: true };
};
// Native messaging framing: 4-byte little-endian length + UTF-8 JSON.
function send(obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  const h = Buffer.alloc(4); h.writeUInt32LE(b.length, 0);
  process.stdout.write(Buffer.concat([h, b]));
}
let buf = Buffer.alloc(0), busy = 0, ended = false;
const maybeExit = () => { if (ended && !busy) { for (const r of runs.values()) try { r.proc.kill(); } catch {} process.exit(0); } };
process.stdin.on('data', chunk => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 4) {
    const n = buf.readUInt32LE(0);
    if (buf.length < 4 + n) break;
    const msg = JSON.parse(buf.subarray(4, 4 + n).toString('utf8'));
    buf = buf.subarray(4 + n);
    busy++;
    const op = ops[msg?.op];
    (op ? op(msg.payload || {}) : Promise.reject(new Error('Unknown op')))
      .then(data => send({ id: msg.id, ok: true, data }))
      .catch(e => { log(`${msg?.op} error: ${e.message}`); send({ id: msg.id, ok: false, error: String(e.message || e) }); })
      .finally(() => { busy--; maybeExit(); });
  }
});
process.stdin.on('end', () => { ended = true; maybeExit(); });
