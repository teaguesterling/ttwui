import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const load = () => loadScripts(['data.js', 'rules/resolve-model.js', 'rules/answer-text.js', 'backends/device.js', 'tools/models.js']);
const KEY = 'test-key-kitchen-0000';
const TURBO = 'Qwen/Qwen3.6-35B-A3B-Turbo';
const GEMMA = 'google/gemma-4-26B-A4B-it';
const QWEN8 = 'Qwen/Qwen3-8B';
const THINKING = { supported: true, toggleable: true, enabled_by_default: true, levels: [], default_level: null };

// The shapes of tests/stub_device.py: /v1/models, /api/v1/models/ (with thinking) and /api/v1/models/running.
function fakeTransport(over = {}) {
  const calls = [];
  const routes = {
    'GET v1 /models': { data: { object: 'list', data: [{ id: TURBO }, { id: GEMMA }, { id: QWEN8 }] } },
    'GET mgmt /models/': { data: { models: [
      { model_id: TURBO, installed: true, thinking: THINKING },
      { model_id: GEMMA, installed: true, thinking: { ...THINKING, toggleable: false } },
      { model_id: QWEN8, installed: true },
    ] } },
    'GET mgmt /models/running': { data: { running: [TURBO], instances: { running: [{ model_id: TURBO, npu_usage: 0.5, status: 'running' }] } } },
    ...over,
  };
  return {
    calls,
    async send(backend, req) {
      calls.push({ backend, req });
      const r = routes[req.method + ' ' + req.base + ' ' + req.path];
      if (r instanceof Error) throw r;
      if (!r) return new Response('{}', { status: 404 });
      return new Response(typeof r.data === 'string' ? r.data : JSON.stringify(r.data), { status: r.status || 200 });
    },
  };
}
const all = (status, data = { error: 'x' }) => Object.fromEntries(['GET v1 /models', 'GET mgmt /models/', 'GET mgmt /models/running'].map((k) => [k, { status, data }]));
const run = (transport, extra) => { const t = load(); return t.tools.models.run({}, { transport, backend: { id: 'kitchen' }, rules: t.rules, ...extra }); };

test('models joins installed, running and loaded npu share', async () => {
  const t = fakeTransport();
  const out = await run(t);
  assert.deepEqual(out.items.map((i) => [i.id, i.installed, i.running, i.npuUsage]), [
    [TURBO, true, true, 0.5], [GEMMA, true, false, null], [QWEN8, true, false, null]]);
  assert.deepEqual(t.calls.map((c) => c.req.method + ' ' + c.req.base + ' ' + c.req.path).sort(),
    ['GET mgmt /models/', 'GET mgmt /models/running', 'GET v1 /models']);
  for (const c of t.calls) assert.equal(c.backend.id, 'kitchen');
});

test('a model listed only by /v1/models is still listed, with thinking null', async () => {
  const t = fakeTransport({ 'GET v1 /models': { data: { data: [{ id: TURBO }, { id: 'extra/model' }] } } });
  const out = await run(t);
  const extra = out.items.find((i) => i.id === 'extra/model');
  assert.deepEqual([extra.installed, extra.thinking, extra.running], [true, null, false]);
});

test('an entry the catalog marks installed false is not installed', async () => {
  const t = fakeTransport({ 'GET mgmt /models/': { data: { models: [{ model_id: TURBO, installed: false }] } },
    'GET v1 /models': { data: { data: [] } } });
  const out = await run(t);
  assert.equal(out.items.find((i) => i.id === TURBO).installed, false);
  assert.equal(out.roles.find((r) => r.role === 'fast').model, null, 'a model that is not installed fills no role');
});

test('the catalog may be a list, or hold fullname: as Device.installed reads it', async () => {
  const t = fakeTransport({ 'GET mgmt /models/': { data: [{ fullname: GEMMA }, { model_id: TURBO }, 'junk', null, {}] } });
  const out = await run(t);
  assert.ok(out.items.some((i) => i.id === GEMMA) && out.items.some((i) => i.id === TURBO));
  assert.ok(out.items.every((i) => typeof i.id === 'string' && i.id));
});

test('models lists every listed role, null when not installed', async () => {
  const t = fakeTransport({ 'GET v1 /models': { data: { data: [{ id: GEMMA }] } },
    'GET mgmt /models/': { data: { models: [{ model_id: GEMMA, installed: true }] } } });
  const { roles, items } = await run(t);
  const t2 = load();
  assert.deepEqual(roles.map((r) => r.role), t2.data.roles.LISTED_ROLES);
  const by = Object.fromEntries(roles.map((r) => [r.role, r.model]));
  assert.equal(by.fast, GEMMA);
  assert.equal(by.smart, GEMMA);
  assert.equal(by.embed, null);
  assert.equal(by.tts, null);
  assert.deepEqual(items[0].roles.sort(), ['fast', 'ocr', 'smart']);   // gemma is also in the ocr list of roles.json
});

test('a user assignment of a role wins over the first installed model — source: user_alias', async () => {
  const out = await run(fakeTransport(), { roles: { fast: QWEN8 } });
  assert.equal(out.roles.find((r) => r.role === 'fast').model, QWEN8);
  assert.ok(out.items.find((i) => i.id === QWEN8).roles.includes('fast'));
  assert.ok(!out.items.find((i) => i.id === TURBO).roles.includes('fast'));
  // an assignment to a model the device does not have fills no role
  const gone = await run(fakeTransport(), { roles: { fast: 'gone/model' } });
  assert.equal(gone.roles.find((r) => r.role === 'fast').model, null);
});

test('roles never throws, whatever the rule does', async () => {
  const t = load();
  const rules = { resolveModel() { throw new Error('boom'); } };
  const out = await t.tools.models.run({}, { transport: fakeTransport(), backend: { id: 'kitchen' }, rules });
  assert.ok(out.roles.every((r) => r.model === null));
});

test('thinking.toggleable false is carried through', async () => {
  const out = await run(fakeTransport());
  assert.deepEqual(out.items.find((i) => i.id === GEMMA).thinking, { supported: true, toggleable: false, enabledByDefault: true });
  assert.deepEqual(out.items.find((i) => i.id === TURBO).thinking, { supported: true, toggleable: true, enabledByDefault: true });
});

test('an entry with no thinking object gives thinking null', async () => {
  const out = await run(fakeTransport());
  assert.equal(out.items.find((i) => i.id === QWEN8).thinking, null);
});

test('a thinking object with missing fields gives false, not a guess', async () => {
  const t = fakeTransport({ 'GET mgmt /models/': { data: { models: [{ model_id: TURBO, installed: true, thinking: {} }] } } });
  const out = await run(t);
  assert.deepEqual(out.items.find((i) => i.id === TURBO).thinking, { supported: false, toggleable: false, enabledByDefault: false });
});

// ---- deviceJson: one place that turns a status into a code ----

for (const [status, code] of [[401, 'key-rejected'], [502, 'device-locked'], [429, 'queue-full'], [500, 'device-error'], [404, 'device-error']]) {
  test('a ' + status + ' raises code ' + code + ' and the message holds no key', async () => {
    const t = fakeTransport(all(status, { error: 'x ' + KEY }));
    await assert.rejects(run(t), (e) => {
      return e instanceof Error && e.code === code && !e.message.includes(KEY) && (code !== 'device-error' || e.status === status);
    });
  });
}

test('a network error raises unreachable; timeout and aborted from the transport pass through', async () => {
  for (const code of ['unreachable', 'timeout', 'aborted']) {
    const t = fakeTransport({ 'GET v1 /models': Object.assign(new Error('x'), { code }) });
    await assert.rejects(run(t), (e) => e.code === code);
  }
  const plain = fakeTransport({ 'GET v1 /models': new TypeError('fetch failed') });
  await assert.rejects(run(plain), (e) => e.code === 'unreachable');
});

test('a 200 with a body that is not JSON is device-error', async () => {
  const t = fakeTransport(all(200, 'not json'));
  await assert.rejects(run(t), (e) => e.code === 'device-error' && e.status === 200);
});

test('the id with a slash is requested as %2F — Review Focus 1', async () => {
  const { backends } = load();
  const calls = [];
  const transport = { async send(b, req) { calls.push(req); return new Response('{"unload_required":false}', { status: 200 }); } };
  const path = '/models/' + encodeURIComponent('Qwen/Qwen3-8B') + '/unload_candidate';
  const out = await backends.device.deviceJson({ transport, backend: { id: 'kitchen' } }, 'mgmt', path);
  assert.deepEqual(out, { unload_required: false });
  assert.equal(calls[0].path, '/models/Qwen%2FQwen3-8B/unload_candidate');
  assert.equal(calls[0].base, 'mgmt');
  assert.equal(calls[0].method, 'GET');
});

test('deviceJson takes a method, a body, a signal and a timeout, and passes them on', async () => {
  const { backends } = load();
  const calls = [];
  const transport = { async send(b, req) { calls.push(req); return new Response('{}', { status: 200 }); } };
  const signal = new AbortController().signal;
  await backends.device.deviceJson({ transport, backend: { id: 'kitchen' }, signal }, 'mgmt', '/models/x/interrupt', { method: 'POST', body: { a: 1 }, timeoutMs: 5000 });
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, { a: 1 });
  assert.equal(calls[0].timeoutMs, 5000);
  assert.equal(calls[0].signal, signal);
});

test('deviceJson with raw returns the unread Response after the same status checks', async () => {
  const { backends } = load();
  const mk = (status) => ({ transport: { async send() { return new Response('data: x\n\n', { status }); } }, backend: { id: 'kitchen' } });
  const res = await backends.device.deviceJson(mk(200), 'v1', '/chat/completions', { method: 'POST', raw: true });
  assert.equal(await res.text(), 'data: x\n\n');
  for (const [status, code] of [[401, 'key-rejected'], [502, 'device-locked'], [429, 'queue-full'], [500, 'device-error']]) {
    await assert.rejects(backends.device.deviceJson(mk(status), 'v1', '/x', { raw: true }), (e) => e.code === code, code);
  }
});

// PR 14 review F-2, CISO F5: a model id is the device's text. It reaches the footer and messages 4 and 8, so it is cleaned at the source.
test('a model id with a bidi override or an escape character is listed without them, in all three routes', async () => {
  const evil = 'evil\u202emodel\u001bX';
  const t = fakeTransport({
    'GET v1 /models': { data: { data: [{ id: evil }, { id: 'only/v1\u202e' }] } },
    'GET mgmt /models/': { data: { models: [{ model_id: evil, installed: true }] } },
    'GET mgmt /models/running': { data: { running: [evil], instances: { running: [{ model_id: evil, npu_usage: 0.25 }] } } },
  });
  const out = await run(t);
  assert.deepEqual(out.items.map((i) => i.id), ['evilmodelX', 'only/v1']);
  const item = out.items[0];
  assert.deepEqual([item.running, item.npuUsage], [true, 0.25], 'the running flag and the npu share still match the cleaned id');
  assert.ok(!JSON.stringify(out).match(/[\u202e\u001b]/), 'no control or bidi character is left in the listing');
});
