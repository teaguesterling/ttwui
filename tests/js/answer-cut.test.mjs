import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const cut = (o) => loadScripts(['rules/answer-cut.js']).rules.answerCut(o);
const base = { finishReason: 'length', limit: 1200, hasContent: true };

test('length with content is cut and exits 4 at the default level — source: cutoff, cut_warning, cut_exit', () => {
  const r = cut(base);
  assert.deepEqual(r, { cut: true, level: 'error', exitCode: 4,
    notice: 'the answer stops at the limit of 1200 tokens. Give more with a higher max_tokens.' });
});

test('level ok is silent', () => {
  const r = cut({ ...base, level: 'ok' });
  assert.deepEqual([r.cut, r.notice, r.exitCode], [true, null, 0]);
});

test('level warn notes without the code', () => {
  const r = cut({ ...base, level: 'warn' });
  assert.equal(r.exitCode, 0);
  assert.match(r.notice, /stops at the limit of 1200 tokens/);
});

test('level fail gives the notice and the code — source: cut_warning (CUT for error and fail)', () => {
  const r = cut({ ...base, level: 'fail' });
  assert.deepEqual([r.exitCode, r.level], [4, 'fail']);
  assert.ok(r.notice);
});

test('unknown level means error — source: cutoff', () => {
  for (const level of ['loud', '', null, 'OK']) {
    const r = cut({ ...base, level });
    assert.deepEqual([r.level, r.exitCode], ['error', 4], String(level));
  }
});

test('the limit named in the notice is the limit that was in effect (512 stays 512, not 1200)', () => {
  const r = cut({ ...base, limit: 512 });
  assert.match(r.notice, /limit of 512 tokens/);
  assert.doesNotMatch(r.notice, /1200/);
});

test('stop is not cut', () => {
  const r = cut({ ...base, finishReason: 'stop' });
  assert.deepEqual(r, { cut: false, level: 'error', exitCode: 0, notice: null });
  assert.equal(cut({ ...base, finishReason: null }).cut, false);
});

test('length with no content is not a cut (an empty answer is another error) — source: Device.ask', () => {
  const r = cut({ ...base, hasContent: false });
  assert.deepEqual([r.cut, r.exitCode, r.notice], [false, 0, null]);
});
