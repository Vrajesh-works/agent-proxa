// Extension checks that run in Node: background.js is loaded against a stub chrome object that accepts any call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const stub = new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : stub), apply: () => stub });
globalThis.chrome = stub;
const { fromApp, PAGE_OPS, ATS, handoffError, MAX_PDF } = await import('../proxa-extension/background.js');

test('S1 only the Proxa app origins may call page ops', () => {
  for (const url of ['http://localhost:8080/app/', 'https://vrajesh-works.github.io/proxa/app/#/home']) assert.ok(fromApp({ url }), url);
  for (const url of ['http://localhost:3000/', 'http://127.0.0.1:8080/', 'https://vrajesh-works.github.io/other/', 'https://vrajesh-works.github.io.evil.com/proxa/',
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
  assert.deepEqual(m.content_scripts.flatMap(c => c.matches), ['http://localhost:8080/*', 'https://vrajesh-works.github.io/proxa/*']);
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
