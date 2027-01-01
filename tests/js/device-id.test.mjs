import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const firstRun = () => loadScripts(['backends/address.js', 'ui/shell.js', 'ui/first-run.js']).ui.firstRun;

// CISO F8: the id left out the scheme, so adding https://host:port over a saved http://host:port replaced that
// device and its key without asking. The scheme is part of the id: the two are separate devices.
test('the same host and port under http and https give two ids', () => {
  const { backendId } = firstRun();
  const a = backendId('http', '192.0.2.7:8080');
  const b = backendId('https', '192.0.2.7:8080');
  assert.notEqual(a, b);
  assert.ok(a.includes('8080') && b.includes('8080') && a.startsWith('http') && b.startsWith('https'), a + ' ' + b);
});

test('the id is a valid store id and keeps the port (two ports are two devices)', () => {
  const { backendId } = firstRun();
  const ID = /^[A-Za-z0-9_-]{1,64}$/;
  for (const s of ['http', 'https']) {
    assert.match(backendId(s, '192.0.2.7:8080'), ID);
    assert.match(backendId(s, '[fe80::1%eth0]:80'), ID);
    assert.match(backendId(s, 'a'.repeat(250)), ID);
    assert.notEqual(backendId(s, '192.0.2.7:8080'), backendId(s, '192.0.2.7:8081'));
  }
});

test('a long address keeps the scheme in the id (the cut is after the scheme)', () => {
  const { backendId } = firstRun();
  const a = backendId('http', 'a'.repeat(80));
  assert.notEqual(a, backendId('https', 'a'.repeat(80)));
  assert.ok(a.startsWith('http-') && a.length <= 64, a);
});
