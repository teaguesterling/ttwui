import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const make = () => loadScripts(['rules/one-at-a-time.js']).rules.oneAtATime();
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };
const tick = () => new Promise((r) => setImmediate(r));

test('same key runs in order — source: Device.lock', async () => {
  const q = make();
  const log = [];
  const g1 = gate();
  const a = q.run('kitchen', async () => { log.push('a-start'); await g1.p; log.push('a-end'); return 1; });
  const b = q.run('kitchen', async () => { log.push('b-start'); log.push('b-end'); return 2; });
  await tick();
  assert.deepEqual(log, ['a-start']);        // b has not started while a runs
  g1.open();
  assert.deepEqual([await a, await b], [1, 2]);
  assert.deepEqual(log, ['a-start', 'a-end', 'b-start', 'b-end']);
});

test('different keys overlap', async () => {
  const q = make();
  const log = [];
  const g1 = gate();
  const a = q.run('kitchen', async () => { log.push('a'); await g1.p; });
  const b = q.run('garage', async () => { log.push('b'); });
  await b;
  assert.deepEqual(log, ['a', 'b']);
  g1.open();
  await a;
});

test('onWait fires for the second call only', async () => {
  const q = make();
  const waits = [];
  const g1 = gate();
  const a = q.run('k', () => g1.p, { onWait: () => waits.push('first') });
  const b = q.run('k', async () => 'b', { onWait: () => waits.push('second') });
  const c = q.run('other', async () => 'c', { onWait: () => waits.push('other-key') });
  await c;
  assert.deepEqual(waits, ['second']);
  g1.open();
  await a; await b;
  // the slot is free again: a later call does not wait
  await q.run('k', async () => 'later', { onWait: () => waits.push('later') });
  assert.deepEqual(waits, ['second']);
});

test('a rejected fn frees the slot', async () => {
  const q = make();
  const a = q.run('k', async () => { throw new Error('boom'); });
  const b = q.run('k', async () => 'ok');
  await assert.rejects(a, /boom/);
  assert.equal(await b, 'ok');
  assert.equal(await q.run('k', async () => 'again'), 'again');
});

test('a synchronous throw frees the slot too', async () => {
  const q = make();
  const a = q.run('k', () => { throw new Error('sync'); });
  await assert.rejects(a, /sync/);
  assert.equal(await q.run('k', async () => 'ok'), 'ok');
});
