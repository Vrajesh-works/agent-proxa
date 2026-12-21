// C10 E2E: the real Proxa app in Chromium (demo account, Replay model). Find matches reads two company boards whose API
// answers are invented here (fictional Acme Labs on Lever, Globex on Ashby), ranks the jobs by skill overlap, drops the
// ones the screens drop, and Tailor writes a resume for the top match and opens it for the gate.
//
// Run: npm run serve (port 8080), then
//   PLAYWRIGHT_CORE=<path to playwright-core/index.mjs> node evidence/e2e/feed-e2e.mjs
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : 'playwright-core');
const HERE = fileURLToPath(new URL('.', import.meta.url));
const EXE = process.env.CHROME || `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1255/chrome-win64/chrome.exe`;
const now = Date.now(), H = 3600e3;
const lever = (id, text, desc, ago) => ({ id, text, categories: { location: 'Boston, MA' }, hostedUrl: `https://jobs.lever.co/acme-labs/${id}`, createdAt: now - ago * H, descriptionPlain: desc, lists: [] });
const LEVER = [
  lever('l1', 'Software Engineer, New Grad', 'You will build Python and FastAPI services with a React front end in TypeScript, on PostgreSQL and AWS.', 5),
  lever('l2', 'Backend Engineer', 'We write Python and Go services on Kubernetes, with Kafka and PostgreSQL.', 2),
  lever('l3', 'Software Engineer, Platform', 'Python on AWS. Active TS/SCI clearance required.', 1),
];
const ASHBY = { jobs: [
  { id: 'a1', title: 'Full Stack Engineer', location: 'Boston, MA', jobUrl: 'https://jobs.ashbyhq.com/globex/a1', publishedAt: new Date(now - 8 * H).toISOString(), descriptionPlain: 'React and Node.js with TypeScript, a GraphQL API, shipped in Docker.' },
  { id: 'a2', title: 'Senior Software Engineer', location: 'Boston, MA', jobUrl: 'https://jobs.ashbyhq.com/globex/a2', publishedAt: new Date(now - 3 * H).toISOString(), descriptionPlain: 'Python and React.' },
] };

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
ctx.setDefaultTimeout(20000);
const json = body => r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
await ctx.route('https://api.lever.co/**', json(LEVER));
await ctx.route('https://api.ashbyhq.com/**', json(ASHBY));
const log = (...a) => console.log(...a);
const flat = s => s.replace(/\s+/g, ' ').trim();
let failures = 0;
const expect = (what, ok, got) => { if (!ok) failures++; log(`${ok ? 'PASS' : 'FAIL'} ${what}${ok ? '' : ` (got ${JSON.stringify(got)})`}`); };
const errors = [];

try {
  const app = await ctx.newPage();
  app.on('pageerror', e => errors.push(e.message));
  // Google's sign-in script logs this when http://localhost:8080 is not an authorized origin of the client ID:
  // Google Cloud setup, not the app. The test signs in with the local test account.
  app.on('console', m => m.type() === 'error' && !/Failed to load resource|GSI_LOGGER]: The given origin is not allowed/.test(m.text()) && errors.push(m.text()));
  await app.goto('http://localhost:8080/app/#/home?demo=1');
  await app.waitForSelector('.nav[data-n="feed"]');
  await app.evaluate(async () => { const db = await import('/js/db.js'); await db.kvSet('criteria', { ...(await db.kvGet('criteria')), boards: 'lever:acme-labs, ashby:globex' }); });
  await app.click('.nav[data-n="feed"]');
  await app.waitForSelector('#fd-go');
  const before = await app.locator('main').innerText();
  expect('before a search the feed says so', /No search yet/.test(before), before.slice(0, 300));

  await app.click('#fd-go');
  await app.waitForSelector('.fd-row', { timeout: 30000 });
  const titles = await app.locator('.fd-title').allInnerTexts();
  const scores = await app.locator('.fd-score').allInnerTexts();
  log('feed:', titles.map((t, i) => `${flat(scores[i])} ${t}`).join(' | '));
  expect('ranked by skill overlap, best first', titles[0] === 'Software Engineer, New Grad' && titles.includes('Backend Engineer') && titles.includes('Full Stack Engineer'), titles);
  const nums = scores.map(s => parseInt(s, 10));
  expect('scores never rise down the list', nums.every((n, i) => i === 0 || !(n > nums[i - 1])), scores);
  expect('the senior title and the clearance posting are not shown', !titles.some(t => /Senior|Platform/.test(t)), titles);
  const backend = flat(await app.locator('.fd-row', { hasText: 'Backend Engineer' }).innerText());
  log('backend row:', backend);
  expect('missing skills are named on a row', /Kubernetes/.test(backend) && /Kafka/.test(backend), backend);
  const st = await app.locator('#fd-status').innerText();
  expect('the status line counts boards and jobs', /2 boards read, 3 jobs passed your screens, 3 shown/.test(st), st);
  await app.waitForTimeout(600);
  await app.screenshot({ path: join(HERE, 'e2e-45-feed.png') });

  await app.locator('.fd-row').nth(0).locator('[data-tailor]').click();
  await app.waitForURL(/#\/job\//, { timeout: 30000 });
  await app.waitForSelector('#d-approve', { timeout: 30000 });
  const j = await app.evaluate(async () => (await import('/js/db.js')).jobGet('lv:acme-labs:l1'));
  expect('Tailor saved the job and wrote a resume ready for review', j?.status === 'ready' && j.source === 'feed' && !!j.tailored, { status: j?.status, source: j?.source });
  expect('approval is left to the user', !j?.decision, j?.decision);
  await app.waitForTimeout(600);
  await app.screenshot({ path: join(HERE, 'e2e-46-feed-tailored.png') });

  await app.click('.nav[data-n="feed"]');
  await app.waitForSelector('.fd-row');
  const top = app.locator('.fd-row').nth(0);
  expect('a saved job shows Open instead of Tailor', (await top.locator('a.btn').count()) === 1 && (await top.locator('[data-tailor]').count()) === 0, flat(await top.innerText()));

  await app.emulateMedia({ colorScheme: 'dark' });
  await app.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await app.waitForTimeout(400);
  await app.screenshot({ path: join(HERE, 'e2e-47-feed-dark.png') });
  await app.evaluate(() => document.documentElement.dataset.theme = 'light');
  await app.emulateMedia({ colorScheme: 'light' });

  await app.setViewportSize({ width: 390, height: 844 });
  await app.waitForSelector('.toast', { state: 'detached', timeout: 15000 }).catch(() => {});
  await app.waitForTimeout(600);
  await app.screenshot({ path: join(HERE, 'e2e-48-feed-mobile.png') });
  const overflow = await app.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect('no sideways scroll on a phone', overflow <= 0, overflow);
  expect('no console errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
