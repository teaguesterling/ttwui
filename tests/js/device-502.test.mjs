import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const t = loadScripts(['backends/device.js']);
const ctxWith = (status, body) => ({
  backend: { id: 'kitchen' },
  transport: { send: async () => ({ status, ok: false, json: async () => body, clone() { return this; } }) },
});

// ttwui-serve answers 502 {"error":"upstream_unreachable"} when it cannot reach the device. A device that is locked answers 502 itself.
// The two must not look alike: one is "not reachable", the other "locked".
test('a 502 from ttwui-serve that says the device is not reachable is unreachable, not locked', async () => {
  await assert.rejects(t.backends.device.deviceJson(ctxWith(502, { error: 'upstream_unreachable' }), 'mgmt', '/models/running'), (e) => e.code === 'unreachable');
});

test('a 502 with any other body is still a locked device', async () => {
  for (const body of [{ error: 'locked' }, {}, null]) {
    await assert.rejects(t.backends.device.deviceJson(ctxWith(502, body), 'mgmt', '/models/running'), (e) => e.code === 'device-locked');
  }
  const noBody = { backend: { id: 'kitchen' }, transport: { send: async () => ({ status: 502, ok: false, json: async () => { throw new Error('not json'); }, clone() { return this; } }) } };
  await assert.rejects(t.backends.device.deviceJson(noBody, 'mgmt', '/models/running'), (e) => e.code === 'device-locked');
});
