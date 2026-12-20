// Extension checks that run in Node: background.js is loaded against a stub chrome object that accepts any call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const stub = new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : stub), apply: () => stub });
globalThis.chrome = stub;
const { fromApp } = await import('../proxa-extension/background.js');

test('S1 only the Proxa app origins may call page ops', () => {
  for (const url of ['http://localhost:8080/app/', 'https://vrajesh-works.github.io/proxa/app/#/home']) assert.ok(fromApp({ url }), url);
  for (const url of ['http://localhost:3000/', 'http://127.0.0.1:8080/', 'https://vrajesh-works.github.io/other/', 'https://vrajesh-works.github.io.evil.com/proxa/',
    'https://evil.com/?x=http://localhost:8080/', 'not a url', undefined]) assert.ok(!fromApp({ url }), String(url));
});
test('the extension cannot open tabs, run scripts in pages or reach any host but the Claude API', () => {
  const m = JSON.parse(readFileSync(new URL('../proxa-extension/manifest.json', import.meta.url)));
  assert.deepEqual(m.permissions.sort(), ['nativeMessaging', 'sidePanel', 'storage']);
  assert.deepEqual(m.host_permissions, ['https://api.anthropic.com/*']);
});
