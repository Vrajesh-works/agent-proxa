// Extension checks that run in Node: background.js is loaded against a stub chrome object that accepts any call.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const stub = new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : stub), apply: () => stub });
globalThis.chrome = stub;
const { privateHost } = await import('../proxa-extension/background.js');

test('S8/S10 private and reserved hosts are refused', () => {
  for (const h of ['localhost', 'localhost.', 'router', 'printer.local', 'db.internal', 'a.localhost', '127.0.0.1', '10.1.2.3',
    '192.168.0.1', '172.16.0.1', '172.31.9.9', '169.254.169.254', '100.64.0.1', '100.127.255.255', '0.0.0.0', '[::1]'])
    assert.ok(privateHost(h), h);
});
test('S8/S10 public hosts are allowed', () => {
  for (const h of ['boards.greenhouse.io', 'jobs.ashbyhq.com', '100.63.0.1', '100.128.0.1', '172.32.0.1', '8.8.8.8'])
    assert.ok(!privateHost(h), h);
});
