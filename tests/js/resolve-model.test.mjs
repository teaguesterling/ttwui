import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const load = () => loadScripts(['data.js', 'rules/resolve-model.js']);
const TURBO = 'Qwen/Qwen3.6-35B-A3B-Turbo';
const GEMMA = 'google/gemma-4-26B-A4B-it';

test('a role picks the first installed model in list order — source: Device.pick', () => {
  const { rules } = load();
  assert.equal(rules.resolveModel('fast', [GEMMA, TURBO]), TURBO);
  assert.equal(rules.resolveModel('fast', ['Qwen/Qwen3-8B', GEMMA]), GEMMA);
  assert.equal(rules.resolveModel('smart', ['openai/gpt-oss-20b', GEMMA]), GEMMA);
});

test('a model id passes unchanged — source: Device.resolve_model', () => {
  const { rules } = load();
  assert.equal(rules.resolveModel('Qwen/Qwen3-8B', []), 'Qwen/Qwen3-8B');
  assert.equal(rules.resolveModel('anything-else', ['x']), 'anything-else');
  // a role word inside an id, or a name from the object prototype, is not a role
  assert.equal(rules.resolveModel('constructor', []), 'constructor');
  assert.equal(rules.resolveModel('fast/model', []), 'fast/model');
});

test('an alias beats a role — source: user_alias', () => {
  const { rules } = load();
  assert.equal(rules.resolveModel('fast', [TURBO], { aliases: { fast: 'my/model' } }), 'my/model');
  assert.equal(rules.resolveModel('mine', [], { aliases: { mine: 'my/model' } }), 'my/model');
  assert.equal(rules.resolveModel('fast', [TURBO], { aliases: { other: 'x' } }), TURBO);
});

test('instruct means fast and speech means asr — source: SAME_AS, Device.roles', () => {
  const { rules } = load();
  assert.equal(rules.resolveModel('instruct', [GEMMA, TURBO]), TURBO);
  assert.equal(rules.resolveModel('speech', ['nvidia/Parakeet-TDT-0.6B-V3']), 'nvidia/Parakeet-TDT-0.6B-V3');
  assert.equal(rules.resolveModel('thinking', ['Qwen/Qwen3-30B-A3B-Thinking']), 'Qwen/Qwen3-30B-A3B-Thinking');
  assert.equal(rules.resolveModel('voice', ['hexgrad/Kokoro-82M']), 'hexgrad/Kokoro-82M');
});

test('chatFirst leads only for fast, coder and ocr — source: Device.roles, CHAT_ROLES', () => {
  const { rules } = load();
  const installed = ['mine/chat', TURBO, 'Qwen/Qwen3-Embedding-0.6B'];
  for (const role of ['fast', 'coder', 'ocr', 'instruct']) {
    assert.equal(rules.resolveModel(role, installed, { chatFirst: 'mine/chat' }), 'mine/chat', role);
  }
  assert.throws(() => rules.resolveModel('smart', ['mine/chat'], { chatFirst: 'mine/chat' }),
    (e) => e.code === 'not-installed');
  assert.equal(rules.resolveModel('embed', installed, { chatFirst: 'mine/chat' }), 'Qwen/Qwen3-Embedding-0.6B');
  // chatFirst that is not installed is skipped
  assert.equal(rules.resolveModel('fast', [TURBO], { chatFirst: 'mine/chat' }), TURBO);
});

test('no installed model for a role throws not-installed naming the first candidate — source: Device.resolve_model', () => {
  const { rules } = load();
  assert.throws(() => rules.resolveModel('fast', ['unrelated/model'], { label: 'kitchen' }), (e) => {
    assert.equal(e.code, 'not-installed');
    assert.equal(e.message, `no fast model on kitchen: ${TURBO} is not installed, nor any other`);
    return true;
  });
  // chatFirst is the first candidate when it applies
  assert.throws(() => rules.resolveModel('coder', [], { chatFirst: 'mine/chat', label: 'kitchen' }),
    (e) => e.message.includes('mine/chat is not installed'));
  assert.throws(() => rules.resolveModel('fast', []), (e) => e.message.startsWith('no fast model on this device:'));
});

test('roles.json equals the pinned values — source: ROLES', () => {
  const { data } = load();
  const r = data.roles;
  assert.equal(r.ROLES.fast[0], 'Qwen/Qwen3.6-35B-A3B-Turbo');
  assert.equal(Object.keys(r.ROLES).length, 13);
  assert.equal(r.ROLES.classify[0], 'vllm-sr/d3-lite');
  assert.deepEqual(r.CHAT_ROLES, ['fast', 'coder', 'ocr']);
  assert.deepEqual(r.SAME_AS, { instruct: 'fast', thinking: 'smart', voice: 'tts', speech: 'asr' });
  assert.equal(r.LISTED_ROLES.length, 13);
  assert.equal(r.source, 'TTt 8bb899e bin/tiinylib.py');
  assert.equal('VOICES' in r, false);
});
