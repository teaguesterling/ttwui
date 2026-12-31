import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadScripts, loadRecords, WEB } from './load.mjs';

const recordsDir = path.join(WEB, 'tools', 'records');
const tt = () => loadScripts(['tools/schema.js']);
const records = () => loadRecords(recordsDir);
const byName = (n) => records().find((r) => r.name === n);

test('every version one record validates', () => {
  const { validateRecord } = tt().tools.schema;
  const recs = records();
  assert.deepEqual(recs.map((r) => r.name).sort(), ['chat', 'models', 'unlock']);
  for (const r of recs) assert.deepEqual(validateRecord(r), [], r.name);
});

test('a record missing run.module is invalid', () => {
  const { validateRecord } = tt().tools.schema;
  const r = structuredClone(byName('models'));
  delete r.run.module;
  const errs = validateRecord(r);
  assert.ok(errs.some((e) => e.includes('run.module')), errs.join('|'));
});

test('base other than v1 or mgmt is invalid', () => {
  const { validateRecord } = tt().tools.schema;
  const r = structuredClone(byName('models'));
  r.calls[0].base = 'root';
  assert.ok(validateRecord(r).length > 0);
});

test('type outside the set is invalid', () => {
  const { validateRecord } = tt().tools.schema;
  const r = structuredClone(byName('chat'));
  r.params[0].type = 'tensor';
  assert.ok(validateRecord(r).length > 0);
});

test('effectOf maps an unknown value to control', () => {
  const { effectOf } = tt().tools.schema;
  assert.equal(effectOf({ effect: 'delete-everything' }), 'control');
});

test('read/infer/control stay as they are', () => {
  const { effectOf } = tt().tools.schema;
  for (const e of ['read', 'infer', 'control']) assert.equal(effectOf({ effect: e }), e);
});

test('the page treats a missing effect as control', () => {
  const { effectOf } = tt().tools.schema;
  assert.equal(effectOf({}), 'control');
  assert.equal(effectOf(null), 'control');
});

test('no version one record takes bytes input or a file param', () => {
  for (const r of records()) {
    for (const p of r.params) {
      assert.notEqual(p.type, 'bytes', `${r.name}.${p.name}`);
      assert.ok(!/file/i.test(p.format || ''), `${r.name}.${p.name}`);
    }
    assert.ok(!r.binary || (!r.binary.in && !r.binary.out), r.name);
  }
});

test('only unlock needs system-routes in version one', () => {
  for (const r of records()) {
    assert.equal(r.needs, r.name === 'unlock' ? 'system-routes' : 'model-routes', r.name);
  }
});

test('every calls path starting with /sys, /account or /connect is system-routes', () => {
  for (const r of records()) {
    for (const c of r.calls) {
      if (/^\/(sys|account|connect)/.test(c.path)) assert.equal(r.needs, 'system-routes', `${r.name} ${c.path}`);
    }
  }
});

test('chat defaults: max_tokens 1200, timeout 60, cutoff error, record true', () => {
  const chat = byName('chat');
  const p = Object.fromEntries(chat.params.map((x) => [x.name, x]));
  assert.equal(p.max_tokens.default, 1200);
  assert.equal(p.max_tokens.min, 1);
  assert.equal(p.max_tokens.max, 32768);
  assert.equal(p.timeout.default, 60);
  assert.equal(p.cutoff.default, 'error');
  assert.deepEqual(p.cutoff.choices, ['ok', 'warn', 'error', 'fail']);
  assert.equal(p.record.default, true);
  assert.equal(p.prompt.required, true);
  assert.equal(chat.effect, 'infer');
  assert.equal(chat.stream, 'sse');
});

test('chat and models list the calls of the plan', () => {
  const key = (r) => r.calls.map((c) => `${c.method} ${c.base} ${c.path}`);
  assert.deepEqual(key(byName('models')), ['GET v1 /models', 'GET mgmt /models/', 'GET mgmt /models/running']);
  assert.deepEqual(key(byName('chat')), [
    'GET v1 /models', 'GET mgmt /models/', 'GET mgmt /models/running',
    'GET mgmt /models/{model}/unload_candidate', 'POST mgmt /models/{model}/start/stream',
    'POST mgmt /models/{model}/interrupt', 'POST v1 /chat/completions']);
  assert.deepEqual(key(byName('unlock')), ['POST mgmt /account/unlock_with_auth_key', 'POST mgmt /connect']);
});
