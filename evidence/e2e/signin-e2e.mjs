// C16 E2E: sign in to a model from Proxa. The real app, the real unpacked extension and the real Proxa Connector
// (this repo's host.js) in Chromium. Flow: local test sign-in -> Profile, Models: Claude installed, not signed in ->
// the side panel's Sign in opens Profile, Models -> Connect a model adds ChatGPT and starts its sign-in: the card shows
// OpenAI's link and the one-time code, Copy, Open sign-in page -> the tool finishes -> Ready, without a reload ->
// Sign in with Claude: Anthropic's full link and a paste field -> leave the page and come back: still waiting ->
// a wrong code fails with the tool's own words -> Try again, Cancel stops the tool -> Try again, a good code -> Ready.
//
// Test shims, all outside the code under test:
// 1. Chromium finds native hosts under HKCU\Software\Chromium. For this run that key points at this repo's connector;
//    its old value is put back at the end. Google Chrome's own key is not touched.
// 2. Stand-ins for Claude Code and Codex CLI (PROXA_CLAUDE_PATH, PROXA_CODEX_PATH) print what the real tools printed
//    on 2026-12-20 (with a made-up code), hand their browser link to BROWSER as Claude Code does, and finish when the
//    script "approves" them: the step a person takes on OpenAI's or Anthropic's own page, which this test cannot take
//    with a real account. The real tools were checked through the connector separately (log: 47-signin-real-tools.txt).
// 3. OpenAI's and Anthropic's sign-in pages are answered by a stub page, so Open sign-in page is checked without
//    leaving this computer.
// 4. The side panel page is opened as a tab (automation has no real side panel).
// Screenshots never show an email: the test account has none, and the stand-ins report none.
//
// Run: npm run serve (port 8080), then
//   PLAYWRIGHT_CORE=<path to playwright-core/index.mjs> node evidence/e2e/signin-e2e.mjs
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : 'playwright-core');
const HERE = fileURLToPath(new URL('.', import.meta.url));
const EXT = fileURLToPath(new URL('../../proxa-extension/', import.meta.url));
const HOST_JS = fileURLToPath(new URL('../../proxa-connector/host.js', import.meta.url));
const EXE = process.env.CHROME || `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1255/chrome-win64/chrome.exe`;
const APP = 'http://localhost:8080/app/';
const CODE = 'QX7P-4KD2M';
const FULL = 'https://claude.com/cai/oauth/authorize?code=true&client_id=e2e&response_type=code&redirect_uri=http%3A%2F%2Flocalhost%3A51234%2Fcallback&state=e2e';

// Shim 1.
const KEY = 'HKCU\\Software\\Chromium\\NativeMessagingHosts\\com.proxa.connector';
let oldHost = null;
try { oldHost = (execFileSync('reg', ['query', KEY, '/ve'], { encoding: 'utf8' }).match(/REG_SZ\s+(.+)/) || [])[1]?.trim() || null; } catch { /* none */ }
const DIR = mkdtempSync(join(tmpdir(), 'proxa-signin-e2e-'));
writeFileSync(join(DIR, 'host.bat'), `@echo off\r\n"${process.execPath}" "${HOST_JS}" %*\r\n`);
writeFileSync(join(DIR, 'com.proxa.connector.json'), JSON.stringify({ name: 'com.proxa.connector', description: 'Proxa Connector (E2E)', path: join(DIR, 'host.bat'), type: 'stdio',
  allowed_origins: [`chrome-extension://${JSON.parse(readFileSync(fileURLToPath(new URL('../../proxa-connector/extension-id.json', import.meta.url)), 'utf8')).id}/`] }));
execFileSync('reg', ['add', KEY, '/ve', '/t', 'REG_SZ', '/d', join(DIR, 'com.proxa.connector.json'), '/f']);

// Shim 2: one script plays both tools; a file per tool says it is signed in.
const flag = n => join(DIR, n);
writeFileSync(join(DIR, 'tool.js'), `const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const dir = ${JSON.stringify(DIR)}, [tool, ...args] = process.argv.slice(2), a = args.join(' ');
const has = n => fs.existsSync(path.join(dir, n));
const until = (n, then) => { const t = setInterval(() => { if (has(n)) { clearInterval(t); then(); } }, 100); };
if (tool === 'codex' && a === 'login status') { if (has('codex-in')) { console.log('Logged in using ChatGPT'); process.exit(0); } console.log('Not logged in'); process.exit(1); }
if (tool === 'codex' && a === 'login --device-auth') {
  fs.writeFileSync(path.join(dir, 'codex.pid'), String(process.pid));
  process.stdout.write('\\nWelcome to Codex [v\\x1b[90m0.167.0\\x1b[0m]\\n\\nFollow these steps to sign in with ChatGPT using device code authorization:\\n\\n1. Open this link in your browser and sign in to your account\\n   \\x1b[94mhttps://auth.openai.com/codex/device\\x1b[0m\\n\\n2. Enter this one-time code \\x1b[90m(expires in 15 minutes)\\x1b[0m\\n   \\x1b[94m${CODE}\\x1b[0m\\n\\n');
  until('codex-approve', () => { fs.writeFileSync(path.join(dir, 'codex-in'), ''); console.log('Successfully logged in'); process.exit(0); });
} else if (tool === 'claude' && a === 'auth status') { console.log(JSON.stringify({ loggedIn: has('claude-in'), subscriptionType: has('claude-in') ? 'pro' : '' })); process.exit(0); }
else if (tool === 'claude' && a === 'auth login') {
  fs.writeFileSync(path.join(dir, 'claude.pid'), String(process.pid));
  spawnSync('"' + process.env.BROWSER + '" "${FULL}"', { shell: true, stdio: 'ignore' });
  process.stdout.write("Opening browser to sign in\\u2026\\nIf the browser didn't open, visit:\\nhttps://claude.ai/oauth/authorize?z-e2e\\nPaste code here if prompted > ");
  const done = () => { fs.writeFileSync(path.join(dir, 'claude-in'), ''); console.log('Login successful.'); process.exit(0); };
  process.stdin.once('data', d => { if (String(d).trim() === 'GOOD#state') return done(); console.log("Couldn't log in: That code wasn't accepted. It may be incomplete, expired, already used, or from an earlier sign-in attempt."); process.exit(1); });
} else { console.error('stand-in: not used in this test: ' + a); process.exit(1); }
`);
for (const t of ['codex', 'claude']) writeFileSync(join(DIR, `${t}.cmd`), `@echo off\r\n"${process.execPath}" "%~dp0tool.js" ${t} %*\r\n`);
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'proxa-e2e-')), {
  executablePath: EXE, headless: false, viewport: { width: 1360, height: 860 },
  env: { ...process.env, PROXA_CLAUDE_PATH: join(DIR, 'claude.cmd'), PROXA_CODEX_PATH: join(DIR, 'codex.cmd') },
  args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
ctx.setDefaultTimeout(20000);
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:8080' });
const stub = name => r => r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${name} sign-in (stub)</title><p>${name} sign-in page, answered by the test.` });
await ctx.route('https://auth.openai.com/**', stub('OpenAI'));   // shim 3
await ctx.route('https://claude.com/**', stub('Anthropic'));
const log = (...x) => console.log(...x);
const flat = t => t.replace(/\s+/g, ' ').trim();
let failures = 0;
const expect = (what, ok, got) => { if (!ok) failures++; log(`${ok ? 'PASS' : 'FAIL'} ${what}${ok ? '' : ` (got ${JSON.stringify(got)})`}`); };
const errors = [];
const shot = (p, name, o = {}) => p.screenshot({ path: join(HERE, name), ...o });
const noToasts = p => p.evaluate(() => document.querySelector('.toasts')?.remove());
const card = (p, m) => p.locator(`.md[data-p="${m}"]`);
const cardText = async (p, m) => flat(await card(p, m).innerText());
const waitCard = (p, m, re, timeout = 15000) => p.waitForFunction(([m, src]) => new RegExp(src).test(document.querySelector(`.md[data-p="${m}"]`)?.innerText || ''), [m, re.source], { timeout });

try {
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  log('extension', await sw.evaluate(() => chrome.runtime.getManifest().version));

  const app = await ctx.newPage();
  app.on('pageerror', e => errors.push(`app: ${e.message}`));
  app.on('console', m => m.type() === 'error' && !/Failed to load resource|GSI_LOGGER]: The given origin is not allowed/.test(m.text()) && errors.push(`app: ${m.text()}`));
  await app.goto(`${APP}#/home?e2e=1`); await app.reload();
  await app.waitForSelector('.nav[data-n="agent"]');
  // A master from the sample (Replay model), so the app syncs and the side panel knows where the app is.
  await app.evaluate(() => { location.hash = '#/profile/master'; });
  await app.waitForSelector('#m-sample');
  await app.click('#m-sample'); await app.click('#m-read');
  await app.waitForSelector('#e-ok', { timeout: 30000 });
  await app.click('#e-ok');
  await app.waitForSelector('#m-edit');
  await app.evaluate(() => { location.hash = '#/profile/models'; });
  await app.waitForSelector('.md[data-p="claude"] [data-signin="claude"]', { timeout: 30000 });
  const c0 = await cardText(app, 'claude');
  expect('Claude: installed, not signed in, with Sign in with Claude', /Installed, not signed in/.test(c0) && /Sign in with Claude/.test(c0), c0);
  expect('the card says the sign-in is Anthropic\'s own page and keeps the terminal line as a fallback', /Opens Anthropic's own sign-in page\. Proxa never sees your password\. Or run claude auth login in a terminal\./.test(c0), c0);

  // ---- The side panel's Sign in opens Profile, Models (C16c) ----
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 380, height: 860 });
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);   // shim 4
  await panel.waitForSelector('[data-login="claude"]');
  expect('the side panel offers Sign in with Claude', /Sign in with Claude/.test(await panel.locator('[data-login="claude"]').innerText()), '');
  const [opened] = await Promise.all([ctx.waitForEvent('page'), panel.click('[data-login="claude"]')]);
  await opened.waitForLoadState();
  expect('and it opens Profile, Models in the app', opened.url() === `${APP}#/profile/models`, opened.url());
  await opened.close(); await panel.close();

  // ---- ChatGPT: Connect a model starts its sign-in; link and one-time code (C16a-c) ----
  await app.bringToFront();
  await app.click('#md-add');
  await app.click('[data-add="codex"]');
  await app.waitForSelector('.md[data-p="codex"] .sg-code code');
  const c1 = await cardText(app, 'codex');
  expect('connecting ChatGPT goes straight into its sign-in: the two steps and the code', /1 Open OpenAI's sign-in page/.test(c1) && /2 Enter this code there/.test(c1) && c1.includes(CODE), c1);
  expect('the code expires note and a way to cancel', /expires in 15 minutes/.test(c1) && /Waiting for you to finish signing in/.test(c1) && /Cancel/.test(c1), c1);
  const href = await card(app, 'codex').locator('[data-signopen]').getAttribute('href');
  expect('Open sign-in page is OpenAI\'s own device page', href === 'https://auth.openai.com/codex/device', href);
  await card(app, 'codex').locator('[data-copy]').click();
  expect('Copy puts the code on the clipboard', (await app.evaluate(() => navigator.clipboard.readText())) === CODE, '');
  const [auth] = await Promise.all([ctx.waitForEvent('page'), card(app, 'codex').locator('[data-signopen]').click()]);
  await auth.waitForLoadState();
  expect('it opens in a new tab', auth.url() === 'https://auth.openai.com/codex/device', auth.url());
  await auth.close();
  await app.bringToFront(); await noToasts(app); await app.waitForTimeout(400);
  await card(app, 'codex').scrollIntoViewIfNeeded();
  await shot(app, 'e2e-82-signin-chatgpt.png');
  await app.setViewportSize({ width: 390, height: 844 }); await app.waitForTimeout(400);
  await card(app, 'codex').locator('.md-sign').scrollIntoViewIfNeeded(); await noToasts(app);
  await shot(app, 'e2e-83-signin-chatgpt-mobile.png');
  await app.setViewportSize({ width: 1360, height: 860 });
  writeFileSync(flag('codex-approve'), '');   // shim 2: the person finished on OpenAI's page
  await waitCard(app, 'codex', /Ready, ChatGPT plan/);
  expect('once the tool finishes, ChatGPT is Ready without a reload', /Ready, ChatGPT plan/.test(await cardText(app, 'codex')), await cardText(app, 'codex'));
  expect('and a toast says so', /Signed in to Codex CLI/.test(await app.locator('.toasts').innerText().catch(() => '')), '');

  // ---- Claude: the full link, then leave and come back ----
  await app.click('[data-signin="claude"]');
  await app.waitForSelector('.md[data-p="claude"] .sg-paste');
  const c2 = await cardText(app, 'claude');
  expect('Claude: sign in on Anthropic\'s page, and a field for a code if the page shows one', /1 Sign in on Anthropic's page/.test(c2) && /Proxa notices when you are done/.test(c2) && /2 The page shows a code instead\?/.test(c2), c2);
  const chref = await card(app, 'claude').locator('[data-signopen]').getAttribute('href');
  expect('the link is the full one Claude handed its browser (it finishes on this computer), not the printed one', chref === FULL, chref);
  await noToasts(app); await app.waitForTimeout(300);
  await card(app, 'claude').scrollIntoViewIfNeeded();
  await shot(app, 'e2e-84-signin-claude.png');
  await app.evaluate(() => { location.hash = '#/home'; });
  await app.waitForTimeout(1500);
  await app.evaluate(() => { location.hash = '#/profile/models'; });
  await app.waitForSelector('.md[data-p="claude"] .sg-paste');
  expect('leaving Profile, Models and coming back shows the same sign-in, still waiting', (await card(app, 'claude').locator('[data-signopen]').getAttribute('href')) === FULL, '');

  // ---- A wrong code fails with the tool's words; Cancel stops the tool ----
  await card(app, 'claude').locator('.sg-paste input').fill('WRONG');
  await card(app, 'claude').locator('.sg-paste button').click();
  await app.waitForSelector('.md[data-p="claude"] .sg-err');
  const c3 = await cardText(app, 'claude');
  expect('a wrong code: the card says why, in Claude\'s own words, and offers Try again', /That code wasn't accepted/.test(c3) && /Try again/.test(c3), c3);
  await noToasts(app); await app.waitForTimeout(300);
  await card(app, 'claude').scrollIntoViewIfNeeded();
  await shot(app, 'e2e-85-signin-failed.png');
  await app.click('[data-signin="claude"]');
  await app.waitForSelector('.md[data-p="claude"] [data-signcancel]');
  const pid = Number(readFileSync(flag('claude.pid'), 'utf8'));
  await app.click('[data-signcancel="claude"]');
  await app.waitForSelector('.md[data-p="claude"] [data-signin="claude"]');
  await app.waitForTimeout(800);
  expect('Cancel: back to Sign in with Claude, and the tool is stopped', /Sign in with Claude/.test(await cardText(app, 'claude')) && !alive(pid), { alive: alive(pid) });

  // ---- A good code: Ready ----
  await app.click('[data-signin="claude"]');
  await app.waitForSelector('.md[data-p="claude"] .sg-paste');
  await card(app, 'claude').locator('.sg-paste input').fill('  GOOD#state ');
  await card(app, 'claude').locator('.sg-paste button').click();
  await waitCard(app, 'claude', /Ready, pro plan/);
  expect('a good code: Claude is Ready without a reload', /Ready, pro plan/.test(await cardText(app, 'claude')), await cardText(app, 'claude'));
  expect('nothing to sign in to is left on either card', !(await app.locator('[data-signin], .md-sign').count()), '');
  expect('the Models page shows no email', !/[\w.+-]+@[\w-]+\.[\w.]+/.test(await app.locator('#pbody').innerText()), '');
  await noToasts(app); await app.waitForTimeout(300);
  await shot(app, 'e2e-86-signin-both-ready.png');

  expect('no sign-in process is left running', !alive(Number(readFileSync(flag('codex.pid'), 'utf8'))) && !alive(Number(readFileSync(flag('claude.pid'), 'utf8'))), '');
  expect('no console or page errors', errors.length === 0, errors);
} catch (e) {
  failures++; log('FAIL', e.message);
} finally {
  await ctx.close();
  if (oldHost) execFileSync('reg', ['add', KEY, '/ve', '/t', 'REG_SZ', '/d', oldHost, '/f']);
  else execFileSync('reg', ['delete', KEY, '/f']);
  log(`Chromium connector key restored: ${oldHost ? 'old value' : 'removed, as before'}`);
  log(existsSync(flag('codex-in')) && existsSync(flag('claude-in')) ? 'both stand-ins signed in' : 'a stand-in did not sign in');
  log(failures ? `${failures} FAILED` : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
}
