// Extension checks that run in Node: background.js is loaded against a stub chrome object that accepts any call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const stub = new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : stub), apply: () => stub });
globalThis.chrome = stub;
const { fromApp, PAGE_OPS, ATS, handoffError, pdfIntact, MAX_PDF } = await import('../proxa-extension/background.js');

// S12 (2026-12-20): the hosted github.io copy is never trusted. vrajesh-works.github.io is one origin shared by every
// Pages site of that account, so any of them could script a same-origin frame of the app and drive the extension.
test('S1 only the Proxa app origins may call page ops', () => {
  for (const url of ['http://localhost:8080/app/', 'https://proxafor.me/app/#/home', 'https://proxafor.me/']) assert.ok(fromApp({ url }), url);
  for (const url of ['http://localhost:3000/', 'http://127.0.0.1:8080/', 'https://proxafor.me.evil.com/', 'http://proxafor.me/', 'https://www.evil.com/proxafor.me/', 'https://vrajesh-works.github.io/proxa/', 'https://vrajesh-works.github.io/', 'https://vrajesh-works.github.io/agent-proxa/app/',
    'https://evil.com/?x=http://localhost:8080/', 'not a url', undefined]) assert.ok(!fromApp({ url }), String(url));
});
// C6c changed this test (2026-12-20): it used to forbid running scripts in pages. Autofill needs `scripting`, but
// job sites stay optional permissions the user grants in Chrome's own prompt; the only standing host is the Claude API.
test('C6c the extension has standing access only to the Claude API; job sites only through optional permissions', () => {
  const m = JSON.parse(readFileSync(new URL('../proxa-extension/manifest.json', import.meta.url)));
  assert.deepEqual(m.permissions.sort(), ['nativeMessaging', 'scripting', 'sidePanel', 'storage']);
  assert.deepEqual(m.host_permissions, ['https://api.anthropic.com/*']);
  assert.deepEqual(m.optional_host_permissions, ATS);
  assert.deepEqual(ATS, ['https://boards.greenhouse.io/*', 'https://job-boards.greenhouse.io/*', 'https://jobs.lever.co/*', 'https://jobs.ashbyhq.com/*']);
  assert.deepEqual(m.content_scripts.flatMap(c => c.matches), ['http://localhost:8080/*', 'https://proxafor.me/*']);
  assert.deepEqual([...PAGE_OPS].sort(), ['claude', 'handoff', 'ping', 'unstage']);
  const bridgeOps = readFileSync(new URL('../proxa-extension/bridge.js', import.meta.url), 'utf8').match(/OPS = new Set\(\[([^\]]*)\]/)[1];
  assert.deepEqual(bridgeOps.match(/'(\w+)'/g).map(s => s.slice(1, -1)).sort(), [...PAGE_OPS].sort());
});

test('C6c the extension accepts only a fresh, bounded PDF handoff', () => {
  const now = Date.now();
  const ok = { jobId: 'gh:acme:1', validUntil: now + 3600e3, pdf: { base64: 'JVBERi0xLjQK', name: 'r.pdf' }, fields: {} };
  assert.equal(handoffError(ok, now), '');
  assert.equal(handoffError({ ...ok, jobId: '' }, now), 'no job');
  assert.equal(handoffError({ ...ok, validUntil: now - 1 }, now), 'expired');
  assert.equal(handoffError({ ...ok, validUntil: now + 25 * 3600e3 }, now), 'too long');
  assert.equal(handoffError({ ...ok, pdf: { base64: btoa('<html>') } }, now), 'not a PDF');
  assert.equal(handoffError({ ...ok, pdf: { base64: 'JVBERi0x' + 'A'.repeat(Math.ceil(MAX_PDF * 4 / 3)) } }, now), 'too large');
  assert.equal(handoffError(null, now), 'no job');
});

// Security review of de0df06 (2026-12-20): the extension recomputes the PDF's SHA-256 instead of trusting the page's.
test('C6c the extension refuses a handoff whose PDF does not match its SHA-256', async () => {
  const b64 = btoa('%PDF-1.4 fixture');
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('%PDF-1.4 fixture')))].map(x => x.toString(16).padStart(2, '0')).join('');
  assert.equal(await pdfIntact({ base64: b64, sha256: sha }), true);
  assert.equal(await pdfIntact({ base64: b64, sha256: sha.replace(/^./, c => (c === '0' ? '1' : '0')) }), false);
  assert.equal(await pdfIntact({ base64: btoa('%PDF-1.4 swapped'), sha256: sha }), false);
  assert.equal(await pdfIntact({ base64: b64 }), false);
});
