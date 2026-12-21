#!/usr/bin/env node
// Proxa Connector: Chrome native messaging host that runs the user's own, unmodified model command line tools:
// Claude Code or Codex CLI (ChatGPT) (C13a; Gemini CLI is refused for now, see SOON). Proxa never sees or stores a
// credential; each tool signs in through its own flow (`claude auth login`, `codex login`).
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '0.5.0';
// Each call gets its own private folder (mkdtemp, owner-only) as its working folder, removed afterwards.
const LOG = path.join(os.homedir(), '.proxa-connector.log');
const log = m => { try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${m}\n`); } catch {} };
const WIN = process.platform === 'win32';

// The model names each tool accepts; anything else is the first (the tool's default for Codex and Gemini).
const MODELS = { claude: ['sonnet', 'opus', 'haiku'], codex: ['default'], gemini: ['default'] };
const NAMES = { claude: 'Claude Code', codex: 'Codex CLI', gemini: 'Gemini CLI' };
// Gemini CLI keeps its read-only tools on and can load the user's own MCP servers and GEMINI.md, so until Proxa can
// lock it down as tightly as the others the connector refuses to run it (C13a). Its status is still reported.
const SOON = ['gemini'];
function usable(provider) {
  if (!MODELS[provider]) throw new Error(`Unknown provider: ${provider}`);
  if (SOON.includes(provider)) throw new Error(`${NAMES[provider]} is not supported by Proxa yet. Use Claude Code or Codex CLI.`);
}

// `where` (Windows) lists every match; npm installs a shell script and a .cmd side by side, and only the .exe or .cmd
// runs from Windows.
function pickBin(out, platform = process.platform) {
  const list = String(out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (platform !== 'win32') return list[0] || null;
  return list.find(s => /\.exe$/i.test(s)) || list.find(s => /\.cmd$/i.test(s)) || null;
}
function findBin(name) {
  const exe = WIN ? `${name}.exe` : name;
  const known = {
    claude: [process.env.PROXA_CLAUDE_PATH, path.join(os.homedir(), '.local', 'bin', exe), path.join(os.homedir(), '.claude', 'local', exe), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'],
    codex: [process.env.PROXA_CODEX_PATH, '/opt/homebrew/bin/codex', '/usr/local/bin/codex'],
    gemini: [process.env.PROXA_GEMINI_PATH, '/opt/homebrew/bin/gemini', '/usr/local/bin/gemini'],
  }[name].filter(Boolean);
  for (const c of known) if (fs.existsSync(c)) return c;
  try { return pickBin(execFileSync(WIN ? 'where' : 'which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return null; }
}

// A .cmd runs only through cmd.exe, which splits on spaces and treats & | < > ^ as commands, so each argument is
// quoted. No argument ever holds user text (the prompt goes on standard input); a quote inside one is refused.
function quoteWin(a) {
  a = String(a);
  if (a.includes('"')) throw new Error('An argument with a quote cannot be passed safely');
  return a === '' || /[\s&|<>^()%!,;=]/.test(a) ? `"${a}"` : a;
}

function run(bin, args, input, timeoutMs = 300000, cwd = os.tmpdir()) {
  return new Promise((resolve, reject) => {
    const cmd = WIN && /\.cmd$/i.test(bin);
    const p = cmd
      ? spawn([bin, ...args].map(quoteWin).join(' '), { cwd, windowsHide: true, shell: true, env: { ...process.env, NO_COLOR: '1' } })
      : spawn(bin, args, { cwd, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill(); reject(new Error(`${path.basename(bin)} timed out`)); }, timeoutMs);
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('error', e => { clearTimeout(t); reject(e); });
    p.on('close', code => { clearTimeout(t); resolve({ code, out, err }); });
    if (input != null) p.stdin.end(input); else p.stdin.end();
  });
}

// C13a: the locks for each tool. Claude Code has every tool off. Codex has its acting features off one by one, in a
// read-only sandbox. Gemini has no such switch: default approval mode, so nothing that writes or needs approval runs.
// Every Codex feature that lets it act: the shell, command execution, apps, browser and computer use, images, plugins,
// hooks and skills (`codex features list`). With these off, a request to read a file gets no tool to do it with.
const CODEX_OFF = ['shell_tool', 'unified_exec', 'apps', 'browser_use', 'computer_use', 'view_image', 'image_generation', 'plugins', 'hooks', 'skill_search', 'tool_suggest'];
const GEMINI_ASK = 'Follow the INSTRUCTIONS and answer the REQUEST above. Reply with the answer only.';
function argsFor(provider, { model, sysFile, dir, outFile }) {
  const m = MODELS[provider];
  if (!m) throw new Error(`Unknown provider: ${provider}`);
  const pick = m.includes(model) ? model : m[0];
  if (provider === 'claude') return ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence',
    '--safe-mode', '--strict-mcp-config', '--disable-slash-commands', '--setting-sources', '',
    '--system-prompt-file', sysFile, '--model', pick];
  if (provider === 'codex') return ['exec', '--sandbox', 'read-only', '-c', 'approval_policy=never', '-c', 'web_search=disabled', '--skip-git-repo-check',
    '--ephemeral', '--ignore-user-config', '--ignore-rules', ...CODEX_OFF.flatMap(f => ['--disable', f]),
    '--color', 'never', '-C', dir, '-o', outFile, ...(pick === 'default' ? [] : ['-m', pick]), '-'];
  return ['--approval-mode', 'default', '--extensions', 'none', ...(pick === 'default' ? [] : ['-m', pick]), '-p', GEMINI_ASK];
}
// Claude Code reads the system prompt from its file; the other two get it first in the same input.
const promptFor = (provider, system, user) => (provider === 'claude' ? String(user)
  : `INSTRUCTIONS\n${system}\n\nREQUEST\n${user}`);

const LOGIN = { claude: ['auth', 'login'], codex: ['login'], gemini: [] };
const notSignedIn = (provider, msg) => /log ?in|auth|credential|unauthori[sz]ed|api key/i.test(msg)
  ? new Error(`${NAMES[provider]} is not signed in. Run "${[provider, ...LOGIN[provider]].join(' ')}" once in a terminal.`) : null;
const tail = s => String(s || '').trim().split(/\r?\n/).slice(-6).join(' ').slice(-400);

async function statusOf(provider) {
  const bin = findBin(provider);
  if (!bin) return { installed: false };
  if (provider === 'claude') {
    const r = await run(bin, ['auth', 'status'], null, 30000);
    let s = {};
    try { s = JSON.parse(r.out); } catch {}
    return { installed: true, loggedIn: !!s.loggedIn, email: s.email || '', plan: s.subscriptionType || s.authMethod || '' };
  }
  if (provider === 'codex') {
    const r = await run(bin, ['login', 'status'], null, 30000);
    const text = `${r.out}\n${r.err}`;
    return { installed: true, loggedIn: r.code === 0 && /logged in/i.test(text), plan: (text.match(/logged in using (\w+)/i) || [])[1] || '' };
  }
  return { installed: true, loggedIn: fs.existsSync(path.join(os.homedir(), '.gemini', 'oauth_creds.json')) || !!process.env.GEMINI_API_KEY, plan: '' };
}

const ops = {
  async status() {
    const out = { connector: VERSION };
    await Promise.all(Object.keys(MODELS).map(async p => {
      try { out[p] = await statusOf(p); } catch (e) { out[p] = { installed: false, error: e.message }; }
    }));
    return out;
  },
  async login({ provider = 'claude' } = {}) {
    usable(provider);
    const bin = findBin(provider);
    if (!bin) throw new Error(`${NAMES[provider]} is not installed`);
    // Opens the tool's own sign-in in a visible terminal. Proxa never touches the credentials.
    const args = LOGIN[provider];
    if (WIN) spawn('cmd.exe', ['/c', 'start', `"${NAMES[provider]} sign-in"`, 'cmd', '/k', bin, ...args], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('osascript', ['-e', `tell application "Terminal" to do script "${[bin, ...args].join(' ')}"`], { detached: true, stdio: 'ignore' }).unref();
    else spawn('x-terminal-emulator', ['-e', bin, ...args], { detached: true, stdio: 'ignore' }).unref();
    return { started: true };
  },
  async ask({ provider = 'claude', system = '', user = '', model = '' }) {
    usable(provider);
    const bin = findBin(provider);
    if (!bin) throw new Error(`${NAMES[provider]} is not installed on this computer.`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proxa-'));
    fs.chmodSync(dir, 0o700);
    const sysFile = path.join(dir, 'system.txt'), outFile = path.join(dir, 'out.txt');
    if (provider === 'claude') fs.writeFileSync(sysFile, String(system), { flag: 'wx', mode: 0o600 });
    try {
      const r = await run(bin, argsFor(provider, { model, sysFile, dir, outFile }), promptFor(provider, system, user), 300000, dir);
      if (provider === 'claude') {
        let j;
        try { j = JSON.parse(r.out); } catch { throw new Error(tail(r.err || r.out) || 'Claude Code returned no output'); }
        if (j.is_error) { const msg = String(j.result || j.api_error_status || 'Claude Code error'); throw notSignedIn(provider, msg) || new Error(msg.slice(0, 400)); }
        return { text: j.result || '', usage: { input: j.usage?.input_tokens, output: j.usage?.output_tokens }, ms: j.duration_ms };
      }
      const text = provider === 'codex' ? (fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : '') : r.out;
      if (r.code !== 0 || !text.trim()) { const msg = tail(r.err || r.out) || `${NAMES[provider]} returned no output`; throw notSignedIn(provider, msg) || new Error(msg); }
      return { text: text.trim() };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
};

module.exports = { MODELS, CODEX_OFF, argsFor, promptFor, pickBin, quoteWin, ops };

// Native messaging framing: 4-byte little-endian length + UTF-8 JSON.
function send(obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  const h = Buffer.alloc(4); h.writeUInt32LE(b.length, 0);
  process.stdout.write(Buffer.concat([h, b]));
}
if (require.main === module) {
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
}
