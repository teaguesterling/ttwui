import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';
import { json } from './fake-device.mjs';

const KEY = 'test-key-kitchen-0000';
const load = () => loadScripts(['data.js', 'rules/printable.js', 'backends/device.js', 'tools/schema.js', 'tools/runner.js', 'tools/unlock.js']);

// A device that is locked until the unlock call, then reports "unlocking" for `slowAfter` asks and then "unlocked".
function lockedDevice({ key = KEY, slowAfter = 0, unlockStatus = 200 } = {}) {
  const calls = [];
  let unlocked = false;
  let asks = 0;
  return {
    calls,
    async send(backend, req) {
      calls.push({ backend, req: { ...req, body: req.body === undefined ? undefined : structuredClone(req.body) } });
      const k = req.method + ' ' + req.base + ' ' + req.path;
      if (k === 'POST mgmt /account/unlock_with_auth_key') {
        if (unlockStatus !== 200) return json({ error: 'x' }, unlockStatus);
        if (req.body.auth_key !== key) return json({ error: 'auth_failed' }, 401);
        unlocked = true;
        return json({ status: 'ok', data_state: 'unlocking' });
      }
      if (k === 'POST mgmt /connect') return json({ data_state: unlocked && asks++ >= slowAfter ? 'unlocked' : (unlocked ? 'unlocking' : 'locked') });
      return json({}, 404);
    },
  };
}
const ctxFor = (transport, over = {}) => ({ transport, backend: { id: 'kitchen', name: 'kitchen' }, keyOf: async () => KEY, confirm: async () => true, wait: async () => {}, ...over });

test('unlock sends the key in the body of the unlock route only, then asks the data state — source: ttt unlock', async () => {
  const t = load();
  const dev = lockedDevice();
  const out = await t.tools.runner.runTool(t.data.records.unlock, {}, ctxFor(dev));
  assert.deepEqual(dev.calls.map((c) => c.req.method + ' ' + c.req.base + ' ' + c.req.path),
    ['POST mgmt /account/unlock_with_auth_key', 'POST mgmt /connect']);
  assert.deepEqual(dev.calls[0].req.body, { auth_key: KEY });
  assert.deepEqual(dev.calls[1].req.body, { auth_key: '' }, 'the data-state call carries no key');
  assert.equal(out.dataState, 'unlocked');
  assert.ok(dev.calls.every((c) => c.backend.id === 'kitchen'));
});

test('the result and the calls other than unlock never hold the key', async () => {
  const t = load();
  const dev = lockedDevice();
  const out = await t.tools.runner.runTool(t.data.records.unlock, {}, ctxFor(dev));
  assert.ok(!JSON.stringify(out).includes(KEY));
  assert.ok(!JSON.stringify(dev.calls.slice(1)).includes(KEY));
});

test('a rejected key is key-rejected, and the message does not hold the key', async () => {
  const t = load();
  const dev = lockedDevice({ key: 'test-key-kitchen-1111' });
  await assert.rejects(t.tools.runner.runTool(t.data.records.unlock, {}, ctxFor(dev)), (e) => e.code === 'key-rejected' && !e.message.includes(KEY));
});

test('a device that is still unlocking is asked again, then reports unlocked', async () => {
  const t = load();
  const dev = lockedDevice({ slowAfter: 2 });
  const out = await t.tools.runner.runTool(t.data.records.unlock, {}, ctxFor(dev));
  assert.equal(out.dataState, 'unlocked');
  assert.equal(dev.calls.filter((c) => c.req.path === '/connect').length, 3);
});

test('a device that never reports unlocked ends with device-locked after a few asks, not a hang', async () => {
  const t = load();
  const dev = lockedDevice({ slowAfter: 1000 });
  await assert.rejects(t.tools.runner.runTool(t.data.records.unlock, {}, ctxFor(dev)), (e) => e.code === 'device-locked');
  assert.ok(dev.calls.filter((c) => c.req.path === '/connect').length <= 10);
});

test('without the click (a confirm that says no) nothing is sent — unlock is a control tool', async () => {
  const t = load();
  const dev = lockedDevice();
  await assert.rejects(t.tools.runner.runTool(t.data.records.unlock, {}, ctxFor(dev, { confirm: async () => false })), (e) => e.code === 'declined');
  assert.equal(dev.calls.length, 0);
});
