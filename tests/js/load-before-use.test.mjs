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

test('control characters from the device are stripped from the notice — source: printable', () => {
  const evil = 'v/m\x1b[31m\x07\u0085\ninjected\x00';
  const r = lbu({ model: M, installed: [M], running: [], candidate: { unload_required: true, candidate: { model_id: evil } },
    instances: [{ model_id: evil, npu_usage: 0.3 }] });
  assert.doesNotMatch(r.notice, /[\x00-\x1f\x7f-\x9f]/);
  assert.match(r.notice, /unload v\/m\[31minjected \(0\.3%\)/);      // the share still found by the raw id
  const r2 = lbu({ model: 'a\x1bb', installed: ['a\x1bb'], running: [], candidate: null });
  assert.doesNotMatch(r2.notice, /[\x00-\x1f\x7f-\x9f]/);
});

// One test per Unicode class that printable() removes (security review, Low): Cc, Cf, Zl, Zp, Co, Cn.
const classes = {
  'Cc (control)': '\u001b\u0085\u007f',
  'Cf (format: bidi override, zero width, BOM, soft hyphen)': '\u202e\u200b\ufeff\u00ad',
  'Cf (tag characters)': '\u{e0041}\u{e007f}',
  'Zl (line separator)': '\u2028',
  'Zp (paragraph separator)': '\u2029',
  'Co (private use)': '\ue000\u{f0000}',
  'Cn (unassigned)': '\u0378\u{e0fff}',
};
for (const [name, chars] of Object.entries(classes)) {
  test(`device text: class ${name} is stripped from the notice — source: printable`, () => {
    const victim = 'v' + chars + '/m';
    const r = lbu({ model: M, installed: [M], running: [], candidate: { unload_required: true, candidate: { model_id: victim } },
      instances: [{ model_id: victim, npu_usage: 0.3 }] });
    assert.match(r.notice, /unload v\/m \(0\.3%\)/);        // the raw id still finds the share
    assert.doesNotMatch(r.notice, /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}]/u);
  });
}

test('ordinary text survives printable: letters, digits, spaces, accents, CJK, emoji', () => {
  const victim = 'Qwen/Qwen3 é 模型 😀';
  const r = lbu({ model: M, installed: [M], running: [], candidate: { unload_required: true, candidate: { model_id: victim } } });
  assert.ok(r.notice.includes('unload ' + victim + ' ('), r.notice);
});

test('no candidate answer says the device did not say — source: Device._no_room_notice', () => {
  const r = lbu({ model: M, installed: [M], running: [], candidate: null });
  assert.deepEqual(r, { action: 'confirm-load', notice: 'the device did not say whether big/model-x fits beside the loaded models' });
});

test('fit with no eviction says it fits', () => {
  const r = lbu({ model: M, installed: [M], running: [], candidate: { unload_required: false } });
  assert.deepEqual(r, { action: 'confirm-load', notice: 'big/model-x fits beside the loaded models' });
});
