import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { loadScripts } from './load.mjs';
import { FILES, KEY, TURBO, GEMMA, device, piece, finish, DONE, frame, paths, chatBody } from './fake-device.mjs';

globalThis.crypto = globalThis.crypto || webcrypto;   // Node 18 has no global crypto
const load = () => loadScripts([...FILES, 'tools/chat.js']);
const tick = () => new Promise((r) => setImmediate(r));

// An in-memory thread store with the shape of State.threads: get(id), put(id, thread). Copies in and out.
function threadStore() {
  const map = new Map();
  const puts = [];
  return {
    map, puts,
    async get(id) { return map.has(id) ? structuredClone(map.get(id)) : undefined; },
    async put(id, thread) { puts.push(structuredClone(thread)); map.set(id, structuredClone(thread)); },
  };
}
function setup(devOver = {}, ctxOver = {}) {
  const dev = device(devOver);
  const t = load();
  const threads = threadStore();
  let clock = 0;
  const ctx = {
    transport: dev.transport, backend: { id: 'kitchen', name: 'kitchen' }, rules: t.rules, environ: {}, threads,
    settings: { values: { askBeforeModelChange: 'unload' }, async get(n) { return this.values[n]; } },
    confirm: async () => true, now: () => new Date(Date.UTC(2026, 11, 31, 10, 0, clock++)), ...ctxOver,
  };
  return { t, dev, ctx, threads };
}
async function run(t, params, ctx) {
  const events = [];
  for await (const ev of t.tools.chat.run(params, ctx)) events.push(ev);
  return events;
}
const lastThread = (events) => events.filter((e) => e.type === 'thread').pop().thread;
const messagesSent = (dev, n = -1) => {
  const bodies = dev.transport.calls.filter((c) => c.req.path === '/chat/completions').map((c) => c.req.body.messages);
  return bodies.at(n).map((m) => m.role + ':' + m.content);
};

test('a new thread gets user then answer records', async () => {
  const { t, ctx, threads } = setup();
  const events = await run(t, { prompt: 'Hello there', thread: 't1', max_tokens: 300, timeout: 30, cutoff: 'warn' }, ctx);
  assert.deepEqual(events.map((e) => e.type), ['record', 'piece', 'piece', 'done', 'record', 'thread']);
  const th = lastThread(events);
  assert.equal(th.id, 't1');
  assert.equal(th.name, 'Hello there');
  assert.equal(th.device, 'kitchen');
  assert.equal(th.options, null);
  assert.deepEqual(th.records.map((r) => r.kind), ['user', 'answer']);
  const [u, a] = th.records;
  assert.equal(u.text, 'Hello there');
  assert.equal(a.text, 'Hello');
  assert.equal(a.device, 'kitchen');
  assert.equal(a.model, TURBO);
  assert.equal(a.time, '2026-12-31T10:00:01.000Z');
  assert.deepEqual(a.options, { model: null, think: null, max_tokens: 300, timeout: 30, cutoff: 'warn' });
  assert.equal(threads.puts.length, 1);
  assert.deepEqual(threads.puts[0], th);
  assert.deepEqual(threads.map.get('t1'), th);
});

test('with no thread id a new id is made and returned', async () => {
  const { t, ctx } = setup();
  const th = lastThread(await run(t, { prompt: 'hi' }, ctx));
  assert.match(th.id, /^[A-Za-z0-9_-]{6,64}$/);
});

test('the second turn sends the earlier records', async () => {
  const { t, ctx, dev } = setup();
  await run(t, { prompt: 'one', thread: 't1' }, ctx);
  await run(t, { prompt: 'two', thread: 't1' }, ctx);
  assert.deepEqual(messagesSent(dev, 0), ['user:one']);
  assert.deepEqual(messagesSent(dev, 1), ['user:one', 'assistant:Hello', 'user:two']);
  const th = await ctx.threads.get('t1');
  assert.deepEqual(th.records.map((r) => r.kind), ['user', 'answer', 'user', 'answer']);
});

test('a stream error leaves the user record and an error record', async () => {
  const { t, ctx, threads } = setup({ chat: [piece('Hel'), 'event: error\ndata: ' + JSON.stringify({ error: { message: 'model crashed' } }) + '\n\n'] });
  const events = [];
  await assert.rejects(async () => { for await (const ev of t.tools.chat.run({ prompt: 'hi', thread: 't1' }, ctx)) events.push(ev); },
    (e) => e.code === 'stream');
  assert.equal(events.filter((e) => e.type === 'thread').length, 1, 'the thread event comes before the error');
  const th = threads.map.get('t1');
  assert.deepEqual(th.records.map((r) => r.kind), ['user', 'error']);
  assert.equal(th.records[1].code, 'stream');
  assert.match(th.records[1].text, /model crashed/);
  assert.equal(threads.puts.length, 1);
});

test('an error exchange is not sent again: a user record with no answer drops out of the messages', async () => {
  const { t, ctx, dev } = setup({ chat: [piece('x')] });   // no finish and no DONE: stream error
  await assert.rejects(run(t, { prompt: 'first', thread: 't1' }, ctx), (e) => e.code === 'stream');
  dev.st.chat = [piece('ok'), finish('stop'), DONE];
  await run(t, { prompt: 'second', thread: 't1' }, ctx);
  assert.deepEqual(messagesSent(dev), ['user:second']);
  assert.deepEqual((await ctx.threads.get('t1')).records.map((r) => r.kind), ['user', 'error', 'user', 'answer']);
});

test('a cut answer is stored with cut true and the limit in effect', async () => {
  const { t, ctx, threads } = setup({ chat: [piece('Hel'), finish('length'), DONE] });
  await run(t, { prompt: 'hi', thread: 't1', max_tokens: 5 }, ctx);
  const a = threads.map.get('t1').records[1];
  assert.equal(a.kind, 'answer');
  assert.equal(a.cut, true);
  assert.equal(a.finishReason, 'length');
  assert.equal(a.options.max_tokens, 5);
  const ok = await run(t, { prompt: 'again', thread: 't2' }, ctx);
  void ok;
});

test('an answer that is not cut is stored with cut false', async () => {
  const { t, ctx, threads } = setup();
  await run(t, { prompt: 'hi', thread: 't1' }, ctx);
  assert.equal(threads.map.get('t1').records[1].cut, false);
});

test('cutoff fail withholds a cut answer: an error record with code cut, no answer text', async () => {
  const { t, ctx, threads } = setup({ chat: [piece('Hel'), finish('length'), DONE] });
  await run(t, { prompt: 'hi', thread: 't1', max_tokens: 5, cutoff: 'fail' }, ctx);
  const recs = threads.map.get('t1').records;
  assert.deepEqual(recs.map((r) => r.kind), ['user', 'error']);
  assert.equal(recs[1].code, 'cut');
  assert.ok(!JSON.stringify(recs).includes('Hel"'));
});

test('the default limit is 1200 — UI design, Controls', async () => {
  const { t, ctx, dev, threads } = setup();
  await run(t, { prompt: 'hi', thread: 't1' }, ctx);
  assert.equal(chatBody(dev.transport).max_tokens, 1200);
  assert.deepEqual(threads.map.get('t1').records[1].options, { model: null, think: null, max_tokens: 1200, timeout: 60, cutoff: 'error' });
});

test('record false does not call threads.put and keeps the exchange in memory with notRecorded true', async () => {
  const { t, ctx, threads } = setup();
  const events = await run(t, { prompt: 'secret chat', thread: 't1', record: false }, ctx);
  assert.equal(threads.puts.length, 0);
  assert.equal(threads.map.size, 0);
  const th = lastThread(events);
  assert.deepEqual(th.records.map((r) => [r.kind, r.notRecorded]), [['user', true], ['answer', true]]);
  assert.deepEqual(events.filter((e) => e.type === 'record').map((e) => e.record.notRecorded), [true, true]);
});

test('a not-recorded exchange still sends the earlier records, and later turns do not send the not-recorded one', async () => {
  const { t, ctx, dev, threads } = setup();
  await run(t, { prompt: 'kept', thread: 't1' }, ctx);
  await run(t, { prompt: 'off the record', thread: 't1', record: false }, ctx);
  assert.deepEqual(messagesSent(dev), ['user:kept', 'assistant:Hello', 'user:off the record']);
  const events = await run(t, { prompt: 'after', thread: 't1' }, ctx);
  assert.deepEqual(messagesSent(dev), ['user:kept', 'assistant:Hello', 'user:after']);
  // the view still shows the not-recorded exchange, in order; the store never got it
  assert.deepEqual(lastThread(events).records.map((r) => r.text), ['kept', 'Hello', 'off the record', 'Hello', 'after', 'Hello']);
  assert.deepEqual(threads.map.get('t1').records.map((r) => r.text), ['kept', 'Hello', 'after', 'Hello']);
  assert.ok(threads.puts.every((p) => p.records.every((r) => !('notRecorded' in r))));
});

test('after a reload (a fresh module) the not-recorded exchange is gone', async () => {
  const first = setup();
  await run(first.t, { prompt: 'kept', thread: 't1' }, first.ctx);
  await run(first.t, { prompt: 'off', thread: 't1', record: false }, first.ctx);
  const t2 = load();
  const events = await run(t2, { prompt: 'next', thread: 't1' }, { ...first.ctx, rules: t2.rules });
  assert.deepEqual(lastThread(events).records.map((r) => r.text), ['kept', 'Hello', 'next', 'Hello']);
});

test('a rename in the store is not undone by a later exchange on a thread with not-recorded records', async () => {
  const { t, ctx, threads } = setup();
  await run(t, { prompt: 'kept', thread: 't1' }, ctx);
  await run(t, { prompt: 'off', thread: 't1', record: false }, ctx);
  const stored = threads.map.get('t1');
  threads.map.set('t1', { ...stored, name: 'Renamed' });
  const events = await run(t, { prompt: 'next', thread: 't1' }, ctx);
  assert.equal(lastThread(events).name, 'Renamed');
  assert.equal(threads.puts.at(-1).name, 'Renamed');
});

test('a thread deleted from the store is not brought back by the memory of a not-recorded exchange', async () => {
  const { t, ctx, threads } = setup();
  await run(t, { prompt: 'kept', thread: 't1' }, ctx);
  await run(t, { prompt: 'off', thread: 't1', record: false }, ctx);
  threads.map.delete('t1');
  const events = await run(t, { prompt: 'fresh', thread: 't1' }, ctx);
  assert.deepEqual(lastThread(events).records.map((r) => r.text), ['fresh', 'Hello']);
});

test('the record stores the model id it used, not the role or alias that was asked', async () => {
  const { t, ctx, threads } = setup({ running: [] });
  await run(t, { prompt: 'hi', thread: 't1', model: 'smart' }, ctx);
  const a = threads.map.get('t1').records[1];
  assert.equal(a.model, TURBO);
  assert.equal(a.options.model, 'smart');
});

test('the key typed into the prompt is never stored: the user record holds the scrubbed text', async () => {
  const { t, ctx, threads, dev } = setup({}, { environ: { KITCHEN_KEY: KEY } });
  const events = await run(t, { prompt: 'use ' + KEY + ' please', thread: 't1' }, ctx);
  assert.ok(events.some((e) => e.type === 'scrubbed' && e.names[0] === 'KITCHEN_KEY'));
  assert.ok(!JSON.stringify([...threads.map.values()]).includes(KEY));
  assert.ok(!JSON.stringify(dev.transport.calls.map((c) => c.req)).includes(KEY));
  assert.equal(threads.map.get('t1').records[0].text, 'use [KITCHEN_KEY] please');
});

test('a declined load leaves the user record, no error record, and the decline reaches the caller', async () => {
  const { t, ctx, threads } = setup({}, { confirm: async () => false });
  ctx.settings.values.askBeforeModelChange = 'always';
  await assert.rejects(run(t, { prompt: 'hi', thread: 't1', model: GEMMA }, ctx), (e) => e.code === 'declined');
  assert.deepEqual(threads.map.get('t1').records.map((r) => r.kind), ['user']);
});

test('a model that is not installed is an error record', async () => {
  const { t, ctx, threads } = setup();
  await assert.rejects(run(t, { prompt: 'hi', thread: 't1', model: 'nobody/none' }, ctx), (e) => e.code === 'not-installed');
  assert.deepEqual(threads.map.get('t1').records.map((r) => r.kind), ['user', 'error']);
  assert.equal(threads.map.get('t1').records[1].code, 'not-installed');
});

test('a missing prompt is bad-param', async () => {
  const { t, ctx } = setup();
  await assert.rejects(run(t, { prompt: '' }, ctx), (e) => e.code === 'bad-param');
});

test('the run is a stream tool: the runner returns the events', async () => {
  const { t, ctx } = setup();
  const record = { name: 'chat', title: 'Chat', params: [{ name: 'prompt', type: 'str', required: true }, { name: 'thread', type: 'str' }],
    run: { module: 'tools/chat.js', function: 'run' }, effect: 'infer', stream: 'sse' };
  const rt = loadScripts([...FILES, 'tools/chat.js', 'tools/schema.js', 'tools/runner.js']);
  const out = await rt.tools.runner.runTool(record, { prompt: 'hi', thread: 't1' }, { ...ctx, rules: rt.rules });
  const types = [];
  for await (const ev of out) types.push(ev.type);
  assert.equal(types.at(-1), 'thread');
  void t;
});

// ---- stop ----

test('stop aborts, then posts interrupt for the model', async () => {
  const { t, ctx, dev } = setup({ chat: [piece('Hel')], chatHang: true });
  const events = [];
  const running = (async () => { for await (const ev of t.tools.chat.run({ prompt: 'hi', thread: 't1' }, ctx)) events.push(ev); })();
  running.catch(() => {});
  for (let i = 0; i < 200 && !events.some((e) => e.type === 'piece'); i++) await tick();
  assert.ok(events.some((e) => e.type === 'piece'), 'the stream is running');
  await t.tools.chat.stop(ctx);
  await assert.rejects(running, (e) => e.code === 'aborted');
  assert.deepEqual(dev.st.interrupted, [{ id: TURBO, aborted: true }], 'the request was aborted before the interrupt');
  assert.ok(paths(dev.transport).includes('POST /models/' + encodeURIComponent(TURBO) + '/interrupt'));
  assert.equal(events.filter((e) => e.type === 'thread').length, 1);
  assert.deepEqual((await ctx.threads.get('t1')).records.map((r) => r.kind), ['user'], 'a stopped answer leaves the user record only');
});

test('stop with a failing interrupt does not throw', async () => {
  for (const interruptStatus of [500, 401, 502]) {
    const { t, ctx, dev } = setup({ chat: [piece('Hel')], chatHang: true, interruptStatus });
    const running = (async () => { for await (const ev of t.tools.chat.run({ prompt: 'hi', thread: 't1' }, ctx)); })();
    running.catch(() => {});
    for (let i = 0; i < 200 && !dev.st.chatSignal; i++) await tick();
    await tick();
    await t.tools.chat.stop(ctx);
    await assert.rejects(running, (e) => e.code === 'aborted');
    assert.equal(dev.st.interrupted.length, 1, String(interruptStatus));
  }
  const { t, ctx, dev } = setup({ chat: [piece('Hel')], chatHang: true });
  const send = dev.transport.send;
  dev.transport.send = async (b, r) => { if (r.path.endsWith('/interrupt')) throw new TypeError('network down'); return send(b, r); };
  const running = (async () => { for await (const ev of t.tools.chat.run({ prompt: 'hi', thread: 't1' }, ctx)); })();
  running.catch(() => {});
  for (let i = 0; i < 200 && !dev.st.chatSignal; i++) await tick();
  await tick();
  await t.tools.chat.stop(ctx);
  await assert.rejects(running, (e) => e.code === 'aborted');
});

test('stop with nothing running sends nothing', async () => {
  const { t, ctx, dev } = setup();
  await t.tools.chat.stop(ctx);
  assert.equal(dev.transport.calls.length, 0);
});

test('the interrupt is sent without the signal of the stopped request', async () => {
  const { t, ctx, dev } = setup({ chat: [piece('Hel')], chatHang: true });
  const caller = new AbortController();
  ctx.signal = caller.signal;
  const running = (async () => { for await (const ev of t.tools.chat.run({ prompt: 'hi', thread: 't1' }, ctx)); })();
  running.catch(() => {});
  for (let i = 0; i < 200 && !dev.st.chatSignal; i++) await tick();
  await tick();
  caller.abort();            // the view aborts its own signal, then calls stop
  await t.tools.chat.stop(ctx);
  await assert.rejects(running, (e) => e.code === 'aborted');
  const call = dev.transport.calls.find((c) => c.req.path.endsWith('/interrupt'));
  assert.ok(call, 'the interrupt was sent');
  assert.equal(call.req.signal, undefined);
});

test('a thread whose first exchange is not recorded is named from its first recorded prompt', async () => {
  const { t, ctx, threads } = setup();
  await run(t, { prompt: 'private first question', thread: 't1', record: false }, ctx);
  assert.equal(threads.puts.length, 0, 'nothing stored yet');
  await run(t, { prompt: 'public second question', thread: 't1' }, ctx);
  const stored = threads.puts.at(-1);
  assert.equal(stored.name, 'public second question');
  assert.ok(!JSON.stringify(threads.puts).includes('private first'), 'nothing of the off-record prompt is stored');
});

test('a thread with only not-recorded exchanges is called New thread in the view', async () => {
  const { t, ctx } = setup();
  const events = await run(t, { prompt: 'private first question', thread: 't2', record: false }, ctx);
  assert.equal(lastThread(events).name, 'New thread');
});

test('an answer that echoes a secret of the environment is stored without it', async () => {
  const { t, ctx, threads } = setup({ chat: [piece('the key is ' + KEY), finish('stop'), DONE] }, { environ: { KITCHEN_KEY: KEY } });
  const events = await run(t, { prompt: 'what is it', thread: 't1' }, ctx);
  assert.ok(!JSON.stringify(threads.puts).includes(KEY), 'stored');
  assert.ok(!JSON.stringify(lastThread(events)).includes(KEY), 'in the view thread');
});

test('a view that stops reading early (return) still gets the user record saved (N3)', async () => {
  for (const stopAt of ['record', 'piece']) {
    const { t, ctx, threads } = setup();
    const it = t.tools.chat.run({ prompt: 'hi', thread: 't1' }, ctx);
    for (;;) {
      const { value, done } = await it.next();
      assert.ok(!done, 'the stream ended before ' + stopAt);
      if (value.type === stopAt) break;
    }
    await it.return();
    const th = threads.map.get('t1');
    assert.ok(th, 'nothing was saved when the view stopped at ' + stopAt);
    assert.equal(th.records[0].kind, 'user');
    assert.equal(th.records[0].text, 'hi');
  }
});

// ---- the answer-text rule (PR 11 review F2): the stored record, the screen and the next request get clean text ----

test('the stored answer is clean: a<U+202E>b<ESC>c\\nd\\te is stored as abc\\nd\\te, and the next request sends that — source: answerText', async () => {
  const { t, ctx, threads, dev } = setup({ chat: [piece('a\u202eb'), piece('\u001bc\nd\te'), finish('stop'), DONE] });
  const events = await run(t, { prompt: 'first', thread: 't1' }, ctx);
  assert.equal(events.filter((e) => e.type === 'record').at(-1).record.text, 'abc\nd\te');
  assert.equal(threads.map.get('t1').records.at(-1).text, 'abc\nd\te');
  assert.ok(!JSON.stringify([...threads.map.values()]).includes('\u202e'));
  await run(t, { prompt: 'second', thread: 't1' }, ctx);
  assert.deepEqual(messagesSent(dev), ['user:first', 'assistant:abc\nd\te', 'user:second']);
});

// ---- Task 25: the view gets the load progress through run ----

test('params.onProgress reaches the load of a model that is not loaded', async () => {
  const { t, ctx } = setup({ running: [TURBO] });
  const seen = [];
  await run(t, { prompt: 'hi', thread: 't1', model: GEMMA, onProgress: (p) => seen.push(p) }, ctx);
  assert.ok(seen.length >= 1 && seen[0].status === 'loading', JSON.stringify(seen));
});

// CISO F2: the text of a stream error event is the device's text. It is stored, so it gets the same cut as an answer.
test('the text of a stream error event is stored without a page key and without control or bidi characters', async () => {
  const evil = 'crashed ' + KEY + ' a\u202eb\u001bc';
  const { t, ctx, threads } = setup({ chat: [piece('Hel'), 'event: error\ndata: ' + JSON.stringify({ error: { message: evil } }) + '\n\n'] }, { environ: { KITCHEN_KEY: KEY } });
  await assert.rejects(async () => { for await (const ev of t.tools.chat.run({ prompt: 'hi', thread: 't1' }, ctx)) void ev; }, (e) => e.code === 'stream');
  const rec = threads.map.get('t1').records[1];
  assert.equal(rec.kind, 'error');
  assert.ok(!rec.text.includes(KEY), rec.text);
  assert.ok(!/[\u202e\u001b]/.test(rec.text), JSON.stringify(rec.text));
  assert.match(rec.text, /crashed/);
  assert.ok(!JSON.stringify(threads.puts).includes(KEY), 'the key is in no put');
});

// CISO F3: a lock calls forget(). The text of a not-recorded exchange is then gone from the tool, so a later run on the
// same thread id starts from what the store holds and does not bring the private exchange back on the screen.
test('forget drops the not-recorded exchanges that the tool kept for the page', async () => {
  const { t, ctx } = setup();
  await run(t, { prompt: 'off the record', thread: 't1', record: false }, ctx);
  const before = lastThread(await run(t, { prompt: 'second', thread: 't1', record: false }, ctx));
  assert.equal(before.records.length, 4, 'the tool kept the first exchange in memory');
  t.tools.chat.forget();
  const after = lastThread(await run(t, { prompt: 'third', thread: 't1', record: false }, ctx));
  assert.deepEqual(after.records.map((r) => r.text).filter((x) => x === 'off the record' || x === 'second'), []);
  assert.equal(after.records.length, 2, 'only the new exchange is in the thread');
});

test('forget aborts a request in flight', async () => {
  const { t, ctx } = setup({ chat: [piece('Hel')], chatHang: true });
  const events = [];
  const running = (async () => { for await (const ev of t.tools.chat.run({ prompt: 'hi', thread: 't1' }, ctx)) events.push(ev); })();
  running.catch(() => {});
  for (let i = 0; i < 200 && !events.some((e) => e.type === 'piece'); i++) await tick();
  assert.ok(events.some((e) => e.type === 'piece'), 'the stream is running');
  t.tools.chat.forget();
  await assert.rejects(running, (e) => e.code === 'aborted');
});

// CISO F10: a lock in the middle of a not-recorded answer. The aborted run still reaches save(). It must not write the
// exchange back for the page: a run on the same thread id after the lock starts from what the store holds.
test('an answer that ends after forget does not bring its not-recorded text back', async () => {
  const { t, ctx, dev } = setup({ chat: [piece('Hel')], chatHang: true });
  const events = [];
  const running = (async () => { for await (const ev of t.tools.chat.run({ prompt: 'typed in the dark', thread: 't1', record: false }, ctx)) events.push(ev); })();
  running.catch(() => {});
  for (let i = 0; i < 200 && !events.some((e) => e.type === 'piece'); i++) await tick();
  assert.ok(events.some((e) => e.type === 'piece'), 'the stream is running');
  t.tools.chat.forget();
  await assert.rejects(running, (e) => e.code === 'aborted');
  dev.st.chatHang = false; dev.st.chat = [piece('Hi'), finish('stop'), DONE];
  const again = lastThread(await run(t, { prompt: 'next', thread: 't1', record: false }, ctx));
  assert.ok(!again.records.some((r) => r.text === 'typed in the dark'), JSON.stringify(again.records.map((r) => r.text)));
});
