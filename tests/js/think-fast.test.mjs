import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const tf = () => loadScripts(['rules/think-fast.js']).rules.thinkFast;

test('ask default is 1200 and thinking off — source: bin/ttt ask (MAXTOK), Device.chat', () => {
  const r = tf()({ command: 'ask', mode: 'default' });
  assert.equal(r.maxTokens, 1200);
  assert.equal(r.think, false);
  assert.equal(r.role, null);
});

test('think raises ask to 16384 — source: bin/ttt line 466', () => {
  const r = tf()({ command: 'ask', mode: 'think' });
  assert.deepEqual([r.think, r.role, r.maxTokens], [true, 'smart', 16384]);
});

test('chat default is 1200 and 16384 with think — source: UI design Controls, bin/ttt', () => {
  assert.equal(tf()({ command: 'chat', mode: 'default' }).maxTokens, 1200);
  assert.equal(tf()({ command: 'chat', mode: 'think' }).maxTokens, 16384);
  assert.equal(tf()({ command: 'chat', mode: 'no-think' }).maxTokens, 1200);
});

test('the last of think, no-think and fast wins is one mode value — source: bin/ttt flag parsing (--fast, --smart)', () => {
  const f = tf();
  assert.deepEqual(f({ command: 'chat', mode: 'no-think' }).think, false);
  assert.equal(f({ command: 'chat', mode: 'no-think' }).role, null);
  // one value holds one mode: there is no way to ask for two at once
  for (const mode of ['default', 'think', 'no-think', 'fast']) {
    const r = f({ command: 'chat', mode });
    assert.equal(typeof r.maxTokens, 'number', mode);
  }
  assert.throws(() => f({ command: 'chat', mode: 'think,fast' }), /mode/);
});

test('fast sets role fast and think false', () => {
  const r = tf()({ command: 'chat', mode: 'fast' });
  assert.deepEqual([r.think, r.role], [false, 'fast']);
  assert.equal(r.maxTokens, 1200);
});

test('a given maxTokens is kept even above or below the default — source: tiinylib.max_tokens', () => {
  const f = tf();
  assert.equal(f({ command: 'ask', mode: 'think', maxTokens: 512 }).maxTokens, 512);
  assert.equal(f({ command: 'chat', mode: 'default', maxTokens: 30000 }).maxTokens, 30000);
  assert.equal(f({ command: 'chat', mode: 'default', maxTokens: 1 }).maxTokens, 1);
});

test('thinking off sends both spellings — source: Device.chat', () => {
  const r = tf()({ command: 'ask', mode: 'no-think' });
  assert.deepEqual(r.fragment, { chat_template_kwargs: { enable_thinking: false }, enable_thinking: false });
  assert.deepEqual(tf()({ command: 'chat', mode: 'think' }).fragment, { chat_template_kwargs: { enable_thinking: true } });
});

test('default chat sends no thinking field — source: Device.stream', () => {
  const r = tf()({ command: 'chat', mode: 'default' });
  assert.equal(r.think, null);
  assert.deepEqual(r.fragment, {});
});
