#!/usr/bin/env node
// Proxa Connector: Chrome native messaging host that runs the user's own, unmodified Claude Code.
// Proxa never sees or stores Claude credentials; sign-in happens in Anthropic's own flow (`claude auth login`).
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '0.4.0';
// Each Claude call gets its own private folder (mkdtemp, owner-only), removed afterwards. No shared fixed paths.
const LOG = path.join(os.homedir(), '.proxa-connector.log');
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

function run(bin, args, input, timeoutMs = 300000, cwd = os.tmpdir()) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { cwd, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } });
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
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proxa-'));
    fs.chmodSync(dir, 0o700);
    const sysFile = path.join(dir, 'system.txt');
    fs.writeFileSync(sysFile, String(system), { flag: 'wx', mode: 0o600 });
    const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence',
      '--safe-mode', '--strict-mcp-config', '--disable-slash-commands', '--setting-sources', '',
      '--system-prompt-file', sysFile, '--model', MODELS.has(model) ? model : 'sonnet'];
    try {
      const r = await run(bin, args, String(user), 300000, dir);
      let j;
      try { j = JSON.parse(r.out); } catch { throw new Error((r.err || r.out || 'Claude Code returned no output').slice(0, 400)); }
      if (j.is_error) {
        const msg = String(j.result || j.api_error_status || 'Claude Code error');
        if (/log ?in|auth|credential/i.test(msg)) throw new Error('Claude Code is not signed in. Click "Sign in to Claude" in Proxa.');
        throw new Error(msg.slice(0, 400));
      }
      return { text: j.result || '', usage: { input: j.usage?.input_tokens, output: j.usage?.output_tokens }, ms: j.duration_ms };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
};


// Native messaging framing: 4-byte little-endian length + UTF-8 JSON.
function send(obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  const h = Buffer.alloc(4); h.writeUInt32LE(b.length, 0);
  process.stdout.write(Buffer.concat([h, b]));
}
let buf = Buffer.alloc(0), busy = 0, ended = false;
const maybeExit = () => { if (ended && !busy) process.exit(0); };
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
