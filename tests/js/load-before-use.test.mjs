import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const lbu = (o) => loadScripts(['rules/load-before-use.js']).rules.loadBeforeUse(o);
const M = 'big/model-x';
const room = { unload_required: true, candidate: { model_id: 'google/gemma-4-26B-A4B-it' },
  target_model: { npu_usage: 0.6 } };

test('loaded model needs no load — source: ensure_service_model', () => {
  assert.deepEqual(lbu({ model: M, installed: [M], running: [M], candidate: room }), { action: 'none', notice: null });
});

test('not installed refuses — source: Device.require_installed', () => {
  const r = lbu({ model: M, installed: ['other'], running: [], candidate: null });
  assert.deepEqual(r, { action: 'refuse', notice: 'big/model-x is not installed on this device' });
  // running wins over installed: a model that is loaded needs nothing
  assert.equal(lbu({ model: M, installed: [], running: [M], candidate: null }).action, 'none');
});

test('eviction notice names the victim and both shares — source: Device._no_room_notice', () => {
  const r = lbu({ model: M, installed: [M], running: ['google/gemma-4-26B-A4B-it'], candidate: room,
    instances: [{ model_id: 'google/gemma-4-26B-A4B-it', npu_usage: 0.3 }] });
  assert.equal(r.action, 'confirm-load');
  assert.equal(r.notice, 'no room beside the loaded models: big/model-x needs 0.6% of the NPU, so the device will unload google/gemma-4-26B-A4B-it (0.3%)');
});

test('unknown figures show a question mark', () => {
  const r = lbu({ model: M, installed: [M], running: [], candidate: { unload_required: true, candidate: { model_id: 'v/m' } } });
  assert.match(r.notice, /needs \?% of the NPU/);
  assert.match(r.notice, /unload v\/m \(\?%\)/);
  const r2 = lbu({ model: M, installed: [M], running: [], candidate: { unload_required: true }, instances: [] });
  assert.match(r2.notice, /unload another model \(\?%\)/);
});

test('no candidate answer says the device did not say — source: Device._no_room_notice', () => {
  const r = lbu({ model: M, installed: [M], running: [], candidate: null });
  assert.deepEqual(r, { action: 'confirm-load', notice: 'the device did not say whether big/model-x fits beside the loaded models' });
});

test('fit with no eviction says it fits', () => {
  const r = lbu({ model: M, installed: [M], running: [], candidate: { unload_required: false } });
  assert.deepEqual(r, { action: 'confirm-load', notice: 'big/model-x fits beside the loaded models' });
});
