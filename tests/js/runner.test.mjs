import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadScripts, loadRecords, WEB } from './load.mjs';

const load = () => loadScripts(['tools/schema.js', 'tools/runner.js']);
const rec = (over = {}) => ({
  name: 'fake', title: 'Fake tool', params: [], run: { module: 'tools/fake.js', function: 'run' },
  calls: [], effect: 'read', stream: 'none', needs: 'model-routes', backends: ['device'], ...over,
});
const P = (over) => ({ name: 'n', type: 'int', ...over });
const norm = (params, raw) => load().tools.runner.normalizeParams(rec({ params }), raw);
const badParam = (name) => (e) => e instanceof Error && e.code === 'bad-param' && e.message.includes(name) && e.param === name;

test('defaults fill in; a param with no default and no value is null', () => {
  const out = norm([P({ name: 'a', default: 7 }), P({ name: 'b', type: 'str' }), P({ name: 'c', type: 'str', default: null })], {});
  assert.deepEqual(out, { a: 7, b: null, c: null });
});

test('a value of null takes the default', () => {
  assert.deepEqual(norm([P({ name: 'a', default: 7 })], { a: null }), { a: 7 });
});

test('int from string; float from string; bool from string', () => {
  const out = norm([P({ name: 'i' }), P({ name: 'f', type: 'float' }), P({ name: 'b', type: 'bool' }), P({ name: 'c', type: 'bool' })],
    { i: ' 42 ', f: '2.5', b: 'true', c: 'false' });
  assert.deepEqual(out, { i: 42, f: 2.5, b: true, c: false });
});

test('a value that is not of the type is bad-param naming the param', () => {
  assert.throws(() => norm([P({ name: 'i' })], { i: '4x' }), badParam('i'));
  assert.throws(() => norm([P({ name: 'i' })], { i: 1.5 }), badParam('i'));
  assert.throws(() => norm([P({ name: 'f', type: 'float' })], { f: 'abc' }), badParam('f'));
  assert.throws(() => norm([P({ name: 'f', type: 'float' })], { f: '' }), badParam('f'));
  assert.throws(() => norm([P({ name: 'b', type: 'bool' })], { b: 'maybe' }), badParam('b'));
  assert.throws(() => norm([P({ name: 's', type: 'str' })], { s: 5 }), badParam('s'));
  assert.throws(() => norm([P({ name: 'l', type: 'list' })], { l: 'x' }), badParam('l'));
});

test('below min and above max are bad-param naming the param', () => {
  const ps = [P({ name: 'max_tokens', min: 1, max: 32768 })];
  assert.throws(() => norm(ps, { max_tokens: 0 }), badParam('max_tokens'));
  assert.throws(() => norm(ps, { max_tokens: '32769' }), badParam('max_tokens'));
  assert.deepEqual(norm(ps, { max_tokens: '32768' }), { max_tokens: 32768 });
  assert.deepEqual(norm(ps, { max_tokens: 1 }), { max_tokens: 1 });
});

test('outside choices is bad-param', () => {
  const ps = [{ name: 'cutoff', choices: ['ok', 'warn', 'error', 'fail'], default: 'error' }];
  assert.throws(() => norm(ps, { cutoff: 'loud' }), badParam('cutoff'));
  assert.deepEqual(norm(ps, { cutoff: 'warn' }), { cutoff: 'warn' });
  assert.deepEqual(norm(ps, {}), { cutoff: 'error' });
});

test('missing required is bad-param, also for an empty string', () => {
  const ps = [P({ name: 'prompt', type: 'str', required: true })];
  assert.throws(() => norm(ps, {}), badParam('prompt'));
  assert.throws(() => norm(ps, { prompt: null }), badParam('prompt'));
  assert.throws(() => norm(ps, { prompt: '' }), badParam('prompt'));
  assert.deepEqual(norm(ps, { prompt: 'hi' }), { prompt: 'hi' });
});

test('the error message never holds the value (it can be a key or a prompt)', () => {
  for (const [ps, raw] of [[[P({ name: 'i' })], { i: 'test-key-kitchen-0000' }],
    [[{ name: 'c', choices: ['a'] }], { c: 'test-key-kitchen-0000' }]]) {
    assert.throws(() => norm(ps, raw), (e) => e.code === 'bad-param' && !e.message.includes('test-key-kitchen-0000'));
  }
});

test('a param the record does not declare is dropped', () => {
  assert.deepEqual(norm([P({ name: 'a', default: 1 })], { a: 2, address: 'evil', key: 'x', __proto__: { z: 1 } }), { a: 2 });
  assert.deepEqual(norm([], undefined), {});
});

test('the chat record normalizes to its defaults — UI design, Controls', () => {
  const chat = loadRecords(path.join(WEB, 'tools', 'records')).find((r) => r.name === 'chat');
  const out = load().tools.runner.normalizeParams(chat, { prompt: 'hi' });
  assert.deepEqual(out, { prompt: 'hi', thread: null, model: null, think: null, max_tokens: 1200, timeout: 60, cutoff: 'error', record: true });
});

// ---- runTool ----

function registry(over = {}) {
  const seen = [];
  const tools = { fake: { async run(params, ctx) { seen.push({ params, ctx, self: this }); return { ok: true, params }; } }, ...over };
  return { tools, seen };
}
const ctxOf = (tools, over = {}) => ({ tools, confirm: async () => true, ...over });

test('run is called with (params, ctx), on the tool object', async () => {
  const { tools, seen } = registry();
  const ctx = ctxOf(tools);
  const out = await load().tools.runner.runTool(rec({ params: [P({ name: 'a', default: 3 })] }), { a: '5' }, ctx);
  assert.deepEqual(out, { ok: true, params: { a: 5 } });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].ctx, ctx);
  assert.equal(seen[0].self, tools.fake);
});

test('environ, settings, roles and threads reach the tool unchanged', async () => {
  const { tools, seen } = registry();
  const extra = { environ: { TTWUI_KEY: 'x' }, settings: { get() {} }, roles: { fast: 'm' }, threads: { get() {}, put() {} }, signal: new AbortController().signal };
  const ctx = ctxOf(tools, extra);
  await load().tools.runner.runTool(rec(), {}, ctx);
  for (const k of Object.keys(extra)) assert.equal(seen[0].ctx[k], extra[k], k);
});

test('a module name in kebab-case finds the camelCase tool', async () => {
  const { tools, seen } = registry({ streamChat: { run: async () => 'ok' } });
  const r = rec({ run: { module: 'tools/stream-chat.js', function: 'run' } });
  assert.equal(await load().tools.runner.runTool(r, {}, ctxOf(tools)), 'ok');
  assert.equal(seen.length, 0);
});

test('a record whose tool is not loaded throws no-tool', async () => {
  const { runTool } = load().tools.runner;
  await assert.rejects(runTool(rec({ run: { module: 'tools/missing.js', function: 'run' } }), {}, ctxOf({})), (e) => e.code === 'no-tool');
  await assert.rejects(runTool(rec({ run: { module: 'tools/fake.js', function: 'nope' } }), {}, ctxOf(registry().tools)), (e) => e.code === 'no-tool');
});

test('a module or function name that reaches the prototype throws no-tool', async () => {
  const { runTool } = load().tools.runner;
  const { tools } = registry();
  for (const run of [{ module: 'tools/constructor.js', function: 'run' }, { module: 'tools/fake.js', function: 'constructor' },
    { module: 'tools/fake.js', function: 'toString' }, { module: 'tools/__proto__.js', function: 'run' }, { module: 'tools/fake.js', function: '__proto__' }]) {
    await assert.rejects(runTool(rec({ run }), {}, ctxOf(tools)), (e) => e.code === 'no-tool', JSON.stringify(run));
  }
});

test('ctx.tools defaults to ttwui.tools', async () => {
  const ttwui = load();
  ttwui.tools.fake = { run: async () => 'from-default' };
  assert.equal(await ttwui.tools.runner.runTool(rec(), {}, { confirm: async () => true }), 'from-default');
});

test('a read or infer tool never asks confirm', async () => {
  const { tools } = registry();
  let asked = 0;
  const ctx = ctxOf(tools, { confirm: async () => { asked++; return true; } });
  for (const effect of ['read', 'infer']) await load().tools.runner.runTool(rec({ effect }), {}, ctx);
  assert.equal(asked, 0);
});

test('a control tool asks confirm first and a no stops it before the tool runs', async () => {
  const { tools, seen } = registry();
  const messages = [];
  const ctx = ctxOf(tools, { confirm: async (m) => { messages.push(m); return false; } });
  await assert.rejects(load().tools.runner.runTool(rec({ effect: 'control' }), {}, ctx), (e) => e.code === 'declined');
  assert.equal(messages.length, 1);
  assert.equal(typeof messages[0], 'string');
  assert.equal(seen.length, 0);
  ctx.confirm = async () => true;
  await load().tools.runner.runTool(rec({ effect: 'control' }), {}, ctx);
  assert.equal(seen.length, 1);
});

test('the confirm comes before the params are used by the tool, but a bad param stops before the confirm', async () => {
  const { tools, seen } = registry();
  let asked = 0;
  const ctx = ctxOf(tools, { confirm: async () => { asked++; return true; } });
  await assert.rejects(load().tools.runner.runTool(rec({ effect: 'control', params: [P({ name: 'a', required: true })] }), {}, ctx), badParam('a'));
  assert.equal(asked, 0);
  assert.equal(seen.length, 0);
});

test('an unknown or missing effect is treated as control', async () => {
  for (const r of [rec({ effect: 'weird' }), (() => { const x = rec(); delete x.effect; return x; })(), rec({ effect: null })]) {
    const { tools, seen } = registry();
    const ctx = ctxOf(tools, { confirm: async () => false });
    await assert.rejects(load().tools.runner.runTool(r, {}, ctx), (e) => e.code === 'declined');
    assert.equal(seen.length, 0);
  }
});

test('a control tool with no confirm function is declined, not run', async () => {
  const { tools, seen } = registry();
  await assert.rejects(load().tools.runner.runTool(rec({ effect: 'control' }), {}, { tools }), (e) => e.code === 'declined');
  assert.equal(seen.length, 0);
});

test('the runner never reads needs', async () => {
  const { tools } = registry();
  const r = rec();
  Object.defineProperty(r, 'needs', { get() { throw new Error('needs was read'); }, enumerable: true });
  assert.deepEqual((await load().tools.runner.runTool(r, {}, ctxOf(tools))).ok, true);
  assert.ok(!/\.needs\b|'needs'|"needs"/.test(await (await import('node:fs/promises')).readFile(path.join(WEB, 'tools/runner.js'), 'utf8')));
});

test('a stream tool returns an async iterable the caller can iterate', async () => {
  const { tools } = registry({ fake: { async *run(params) { yield { n: 1 }; yield { n: 2 }; } } });
  const out = await load().tools.runner.runTool(rec({ stream: 'sse' }), {}, ctxOf(tools));
  const got = [];
  for await (const x of out) got.push(x.n);
  assert.deepEqual(got, [1, 2]);
});

test('a tool error reaches the caller as it is', async () => {
  const boom = Object.assign(new Error('boom'), { code: 'key-rejected' });
  const { tools } = registry({ fake: { run: async () => { throw boom; } } });
  await assert.rejects(load().tools.runner.runTool(rec(), {}, ctxOf(tools)), (e) => e === boom);
});
