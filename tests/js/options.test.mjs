import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const t = loadScripts(['ui/shell.js', 'ui/options-sheet.js']);
const o = t.ui.options;
const SETTINGS = { maxTokens: 1200, timeoutSeconds: 60, cutoff: 'error' };

test('per-message beats thread beats settings', () => {
  const thread = { max_tokens: 500, timeout: 30, cutoff: 'warn', model: 'fast' };
  assert.deepEqual(o.effective(SETTINGS, null, null), { model: null, think: null, max_tokens: 1200, timeout: 60, cutoff: 'error', record: true });
  assert.deepEqual(o.effective(SETTINGS, thread, null), { model: 'fast', think: null, max_tokens: 500, timeout: 30, cutoff: 'warn', record: true });
  const one = o.effective(SETTINGS, thread, { max_tokens: 99, cutoff: 'fail', record: false, think: false });
  assert.deepEqual(one, { model: 'fast', think: false, max_tokens: 99, timeout: 30, cutoff: 'fail', record: false });
});

test('a value of false or 0 in a higher layer still wins; only null and undefined fall through', () => {
  assert.equal(o.effective(SETTINGS, { record: true }, { record: false }).record, false);
  assert.equal(o.effective(SETTINGS, { think: true }, { think: false }).think, false);
  assert.equal(o.effective(SETTINGS, { max_tokens: 7 }, { max_tokens: null }).max_tokens, 7);
});

test('Think first is disabled for toggleable false, and only then', () => {
  assert.equal(o.thinkDisabled({ supported: true, toggleable: false, enabledByDefault: true }), true);
  assert.equal(o.thinkDisabled({ supported: true, toggleable: true, enabledByDefault: true }), false);
  assert.equal(o.thinkDisabled(null), false, 'no information from the device: not disabled');
});

test('Think first off sends false; on sends true only when the model does not think by default', () => {
  assert.equal(o.thinkParam(false, { toggleable: true, enabledByDefault: true }), false);
  assert.equal(o.thinkParam(true, { toggleable: true, enabledByDefault: false }), true);
  assert.equal(o.thinkParam(true, { toggleable: true, enabledByDefault: true }), null);
  assert.equal(o.thinkParam(true, null), null);
});
