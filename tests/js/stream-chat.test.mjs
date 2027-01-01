import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';
import { FILES, KEY, TURBO, GEMMA, BIG, FIXED, frame, piece, reasoning, finish, DONE, NORMAL, device, paths, chatBody } from './fake-device.mjs';

const load = () => loadScripts(FILES);
function ctxOf(dev, extra = {}) {
  const t = load();
  const settings = { values: { askBeforeModelChange: 'unload' }, async get(n) { return this.values[n]; } };
  return { t, ctx: { transport: dev.transport, backend: { id: 'kitchen', name: 'kitchen' }, rules: t.rules, environ: {}, settings,
    confirm: async () => true, ...extra } };
}
async function collect(iter) {
  const out = [];
  for await (const ev of iter) out.push(ev);
  return out;
}
const user = (content) => ({ role: 'user', content });
const chat = (t, messages, params, ctx) => collect(t.tools.streamChat.streamChat(messages, params, ctx));
const P = (over = {}) => ({ max_tokens: 1200, timeout: 60, think: null, cutoff: 'error', model: null, ...over });

// ---- streamChat ----

test('a normal stream yields pieces then done with finishReason stop', async () => {
  const { t, ctx } = ctxOf(device());
  const out = await chat(t, [user('hi')], P(), ctx);
  assert.deepEqual(out.map((e) => e.type), ['piece', 'piece', 'done']);
  assert.deepEqual(out.slice(0, 2).map((e) => e.text), ['Hel', 'lo']);
  const done = out[2];
  assert.equal(done.text, 'Hello');
  assert.equal(done.finishReason, 'stop');
  assert.equal(done.cut.cut, false);
  assert.equal(done.model, TURBO);
});

test('the request is a stream with the model, the messages and the limit', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  await chat(t, [user('first'), { role: 'assistant', content: 'a1' }, user('second')], P({ max_tokens: 77 }), ctx);
  const body = chatBody(d.transport);
  assert.equal(body.stream, true);
  assert.equal(body.model, TURBO);
  assert.equal(body.max_tokens, 77);
  assert.deepEqual(body.messages.map((m) => m.role + ':' + m.content), ['user:first', 'assistant:a1', 'user:second']);
});

test('infer requests pass infer: true and timeoutMs to the transport', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  await chat(t, [user('hi')], P({ timeout: 12 }), ctx);
  const req = d.transport.calls.find((c) => c.req.path === '/chat/completions').req;
  assert.equal(req.infer, true);
  assert.equal(req.timeoutMs, 12000);
  assert.equal(req.method, 'POST');
  assert.equal(req.base, 'v1');
});

test('length finish yields done with cut.cut true and exitCode 4 — source: cut_warning', async () => {
  const d = device({ chat: [piece('Hel'), finish('length'), DONE] });
  const { t, ctx } = ctxOf(d);
  const out = await chat(t, [user('hi')], P({ max_tokens: 5 }), ctx);
  const done = out[out.length - 1];
  assert.equal(done.type, 'done');
  assert.equal(done.finishReason, 'length');
  assert.equal(done.cut.cut, true);
  assert.equal(done.cut.exitCode, 4);
  assert.match(done.cut.notice, /5 tokens/);
  const ok = await chat(t, [user('hi')], P({ max_tokens: 5, cutoff: 'ok' }), ctx);
  assert.equal(ok[ok.length - 1].cut.exitCode, 0);
});

test('a stream with no finish and no DONE throws code stream — Review Focus 3', async () => {
  const d = device({ chat: [piece('Hel'), piece('lo')] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'stream');
});

test('a stream with a finish but no DONE is complete', async () => {
  const d = device({ chat: [piece('ok'), finish('stop')] });
  const { t, ctx } = ctxOf(d);
  const out = await chat(t, [user('hi')], P(), ctx);
  assert.equal(out[out.length - 1].type, 'done');
});

test("an event: error throws code stream with the device's message", async () => {
  const d = device({ chat: [piece('Hel'), 'event: error\ndata: ' + JSON.stringify({ error: { message: 'model crashed' } }) + '\n\n'] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'stream' && e.message.includes('model crashed'));
  const plain = device({ chat: ['event: error\ndata: plain text failure\n\n'] });
  const c2 = ctxOf(plain);
  await assert.rejects(chat(c2.t, [user('hi')], P(), c2.ctx), (e) => e.code === 'stream' && e.message.includes('plain text failure'));
});

test('an error payload inside a data event throws code stream', async () => {
  const d = device({ chat: [piece('Hel'), frame({ error: { message: 'out of memory' } })] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'stream' && e.message.includes('out of memory'));
});

test('device text in an error goes through printable: control and bidi characters are removed', async () => {
  const bad = 'boom\u0007\u202e evil\u200b';
  const d = device({ chat: ['event: error\ndata: ' + JSON.stringify({ error: { message: bad } }) + '\n\n'] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => {
    return e.code === 'stream' && e.message.includes('boom evil') && !/[\u0007\u202e\u200b]/.test(e.message);
  });
});

test('a data line that is empty or not JSON is skipped, as the source does, and the answer still completes (F5)', async () => {
  const d = device({ chat: ['data: {"choices": [\n\n', 'data:\n\n', ': keep-alive\n\n', ...NORMAL] });
  const { t, ctx } = ctxOf(d);
  const out = await chat(t, [user('hi')], P(), ctx);
  assert.equal(out[out.length - 1].text, 'Hello');
  assert.equal(out[out.length - 1].type, 'done');
});

test('a chunk cut in half by the network is still read', async () => {
  const text = NORMAL.join('');
  for (const cut of [5, 20, text.indexOf('Hel') + 1, text.indexOf('"stop"') + 2, text.length - 3]) {
    const d = device({ chat: [text.slice(0, cut), text.slice(cut)] });
    const { t, ctx } = ctxOf(d);
    const out = await chat(t, [user('hi')], P(), ctx);
    assert.equal(out[out.length - 1].text, 'Hello', 'cut at ' + cut);
  }
});

test('reasoning only throws reasoned-only — Review Focus 5', async () => {
  const d = device({ chat: [reasoning('hmm'), finish('length'), DONE] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'reasoned-only');
});

test('nothing at all throws empty', async () => {
  const d = device({ chat: [finish('stop'), DONE] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'empty');
});

test('reasoning and content: the answer is the content; the reasoning comes back as thinking', async () => {
  const d = device({ chat: [reasoning('hmm '), reasoning('ok'), piece('Answer'), finish('stop'), DONE] });
  const { t, ctx } = ctxOf(d);
  const out = await chat(t, [user('hi')], P(), ctx);
  assert.deepEqual(out.filter((e) => e.type === 'piece').map((e) => e.text), ['Answer']);
  assert.equal(out[out.length - 1].thinking, 'hmm ok');
});

test('think off sends enable_thinking false inside chat_template_kwargs at the top level of the body', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  await chat(t, [user('hi')], P({ think: false }), ctx);
  const body = chatBody(d.transport);
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
  assert.equal(body.enable_thinking, false);   // the second spelling of rules/think-fast.js — source: Device.chat
  assert.equal(body.messages.some((m) => 'chat_template_kwargs' in m), false);
});

test('think null sends no thinking field; think on sends enable_thinking true', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  await chat(t, [user('hi')], P({ think: null }), ctx);
  assert.ok(!('chat_template_kwargs' in chatBody(d.transport)));
  assert.ok(!('enable_thinking' in chatBody(d.transport)));
  const d2 = device();
  const c2 = ctxOf(d2);
  await chat(c2.t, [user('hi')], P({ think: true, max_tokens: 99 }), c2.ctx);
  assert.deepEqual(chatBody(d2.transport).chat_template_kwargs, { enable_thinking: true });
  assert.equal(chatBody(d2.transport).max_tokens, 99);
});

test('a model with thinking.toggleable false is sent no thinking field', async () => {
  const d = device({ running: [FIXED] });
  const { t, ctx } = ctxOf(d);
  await chat(t, [user('hi')], P({ think: false, model: FIXED }), ctx);
  const body = chatBody(d.transport);
  assert.ok(!('chat_template_kwargs' in body) && !('enable_thinking' in body));
  assert.equal(body.model, FIXED);
});

test('the key typed into the prompt is replaced by [KITCHEN_KEY] and a scrubbed event comes first — source: scrub', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d, { environ: { KITCHEN_KEY: KEY } });
  const out = await chat(t, [user('use ' + KEY + ' now'), { role: 'assistant', content: 'fine' }], P(), ctx);
  assert.deepEqual(out[0], { type: 'scrubbed', names: ['KITCHEN_KEY'] });
  const body = chatBody(d.transport);
  assert.equal(body.messages[0].content, 'use [KITCHEN_KEY] now');
  assert.ok(!JSON.stringify(d.transport.calls.map((c) => c.req)).includes(KEY));
  // nothing to scrub: no scrubbed event
  const clean = await chat(t, [user('hello')], P(), ctx);
  assert.ok(!clean.some((e) => e.type === 'scrubbed'));
});

test('a model id is used as given; a role resolves against the installed models', async () => {
  const d = device({ running: [] });
  const { t, ctx } = ctxOf(d);
  const out = await chat(t, [user('hi')], P({ model: GEMMA }), ctx);
  assert.equal(out[out.length - 1].model, GEMMA);
  const byRole = await chat(t, [user('hi')], P({ model: 'smart' }), ctx);
  assert.equal(byRole[byRole.length - 1].model, TURBO);   // smart: Qwen3.6-35B-A3B is not installed, Turbo is next
});

test('no model given: the loaded chat model, else the fast role', async () => {
  const loaded = device({ running: [GEMMA] });
  const a = ctxOf(loaded);
  assert.equal((await chat(a.t, [user('hi')], P(), a.ctx)).pop().model, GEMMA);
  const none = device({ running: [] });
  const b = ctxOf(none);
  assert.equal((await chat(b.t, [user('hi')], P(), b.ctx)).pop().model, TURBO);
});

test('a model that is not installed is refused before any chat request', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P({ model: 'nobody/none' }), ctx), (e) => e.code === 'not-installed' && e.message.includes('nobody/none'));
  assert.ok(!paths(d.transport).includes('POST /chat/completions'));
});

test('transport and device errors keep their codes', async () => {
  for (const [status, code] of [[401, 'key-rejected'], [502, 'device-locked'], [429, 'queue-full']]) {
    const d = device({ chatStatus: status, chat: ['{}'] });
    const { t, ctx } = ctxOf(d);
    await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === code && !e.message.includes(KEY), code);
  }
  const d = device();
  const { t, ctx } = ctxOf(d);
  const send = d.transport.send;
  d.transport.send = async (b, r) => { if (r.path === '/chat/completions') throw Object.assign(new Error('x'), { code: 'unreachable' }); return send(b, r); };
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'unreachable');
});

test('a stream that stalls ends with code timeout after the timeout', async () => {
  const d = device({ chat: [piece('Hel')], chatHang: true });
  const { t, ctx } = ctxOf(d);
  const started = Date.now();
  await assert.rejects(chat(t, [user('hi')], P({ timeout: 0.05 }), ctx), (e) => e.code === 'timeout');
  assert.ok(Date.now() - started < 3000);
});

test('the signal of the caller ends a stream with code aborted', async () => {
  const d = device({ chat: [piece('Hel')], chatHang: true });
  const ac = new AbortController();
  const { t, ctx } = ctxOf(d, { signal: ac.signal });
  const iter = t.tools.streamChat.streamChat([user('hi')], P(), ctx);
  const first = await iter.next();
  assert.equal(first.value.text, 'Hel');
  ac.abort();
  await assert.rejects(iter.next(), (e) => e.code === 'aborted');
});

// ---- ensureLoaded ----

const ensure = (t, model, ctx, opts) => t.tools.ensureLoaded.ensureLoaded(model, ctx, opts);

test('ensureLoaded: a loaded model sends no start', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  assert.deepEqual(await ensure(t, TURBO, ctx), { loaded: true, notice: null });
  assert.ok(!paths(d.transport).some((p) => p.includes('start')));
});

test('ensureLoaded: not loaded and declined sends no start', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d, { confirm: async () => false });
  ctx.settings.values.askBeforeModelChange = 'always';
  await assert.rejects(ensure(t, GEMMA, ctx), (e) => e.code === 'declined');
  assert.ok(!paths(d.transport).some((p) => p.includes('start')));
});

test('ensureLoaded: not loaded and confirmed sends start/stream, reads progress, then checks running', async () => {
  const d = device();
  const asked = [];
  const progress = [];
  const { t, ctx } = ctxOf(d, { confirm: async (m) => { asked.push(m); return true; } });
  ctx.settings.values.askBeforeModelChange = 'always';
  const out = await ensure(t, GEMMA, ctx, { onProgress: (p) => progress.push(p) });
  assert.equal(out.loaded, true);
  assert.deepEqual(progress[0], { status: 'loading', progress: 0.5 });
  assert.equal(asked.length, 1);
  const seq = paths(d.transport);
  const start = seq.indexOf('POST /models/' + encodeURIComponent(GEMMA) + '/start/stream');
  assert.ok(start >= 0, seq.join('\n'));
  assert.equal(seq.slice(start + 1).filter((p) => p === 'GET /models/running').length, 1, 'running is checked once, after the stream');
  assert.ok(seq.lastIndexOf('GET /models/running') > start);
});

test('askBeforeModelChange unload asks only when unload_required is true', async () => {
  const fit = device();
  const a = ctxOf(fit, { confirm: async () => { throw new Error('asked'); } });
  assert.equal((await ensure(a.t, GEMMA, a.ctx)).loaded, true);   // fits beside the loaded model: no question
  const room = device();
  const asked = [];
  const b = ctxOf(room, { confirm: async (m) => { asked.push(m); return true; } });
  await ensure(b.t, BIG, b.ctx);
  assert.equal(asked.length, 1);
});

test('askBeforeModelChange unload asks when the device did not answer the unload_candidate call', async () => {
  const d = device();
  const send = d.transport.send.bind(d.transport);
  d.transport.send = async (b, r) => (r.path.endsWith('/unload_candidate')
    ? new Response('{}', { status: 500 })
    : send(b, r));
  const asked = [];
  const { t, ctx } = ctxOf(d, { confirm: async (m) => { asked.push(m); return false; } });
  await assert.rejects(ensure(t, BIG, ctx), (e) => e.code === 'declined');
  assert.equal(asked.length, 1, 'no answer from the device is not leave to load');
  assert.equal(d.transport.calls.filter((c) => c.req.path.endsWith('/start/stream')).length, 0);
});

test('a missing confirm function refuses a load that needs a question', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  delete ctx.confirm;
  ctx.settings.values.askBeforeModelChange = 'always';
  await assert.rejects(ensure(t, GEMMA, ctx), (e) => e.code === 'declined');
  assert.equal(d.transport.calls.filter((c) => c.req.path.endsWith('/start/stream')).length, 0);
});

test('a secret in an assistant turn of the history is scrubbed before it is sent', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d, { environ: { KITCHEN_KEY: KEY } });
  await chat(t, [user('q1'), { role: 'assistant', content: 'the key is ' + KEY }, user('q2')], P(), ctx);
  const sent = JSON.stringify(chatBody(d.transport));
  assert.ok(!sent.includes(KEY), 'the key was sent');
});

test('always asks on every load', async () => {
  const d = device();
  const asked = [];
  const { t, ctx } = ctxOf(d, { confirm: async (m) => { asked.push(m); return true; } });
  ctx.settings.values.askBeforeModelChange = 'always';
  await ensure(t, GEMMA, ctx);
  assert.equal(asked.length, 1);
});

test('the eviction notice reaches confirm — source: _no_room_notice', async () => {
  const d = device();
  const asked = [];
  const { t, ctx } = ctxOf(d, { confirm: async (m) => { asked.push(m); return false; } });
  await assert.rejects(ensure(t, BIG, ctx), (e) => e.code === 'declined');
  assert.equal(asked[0], 'no room beside the loaded models: big/model-x needs 0.6% of the NPU, so the device will unload ' + GEMMA + ' (?%)');
});

test('confirm also gets what the Confirm a load sheet shows: the model, the device, and the model that will be unloaded (Task 24)', async () => {
  const asked = [];
  const { t, ctx } = ctxOf(device(), { confirm: async (m, info) => { asked.push(info); return false; } });
  await assert.rejects(ensure(t, BIG, ctx), (e) => e.code === 'declined');
  assert.deepEqual(asked[0], { model: BIG, device: 'kitchen', unload: GEMMA });
  // a model that fits beside the loaded ones: nothing is unloaded
  const d = device();
  const again = [];
  const c2 = ctxOf(d, { confirm: async (m, info) => { again.push(info); return false; }, settings: { async get() { return 'always'; } } });
  await assert.rejects(ensure(c2.t, GEMMA, c2.ctx), (e) => e.code === 'declined');
  assert.deepEqual(again[0], { model: GEMMA, device: 'kitchen', unload: null });
});

test('the id with a slash is asked about as %2F — Review Focus 1', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  await ensure(t, GEMMA, ctx);
  assert.ok(paths(d.transport).includes('GET /models/google%2Fgemma-4-26B-A4B-it/unload_candidate'), paths(d.transport).join('\n'));
});

test('a model that is not installed is refused', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d);
  await assert.rejects(ensure(t, 'nobody/none', ctx), (e) => e.code === 'not-installed');
});

test('an aborted signal stops a load with code aborted', async () => {
  const d = device({ startChunks: [frame({ status: 'loading' })], startHang: true, startLoads: false });
  const ac = new AbortController();
  const { t, ctx } = ctxOf(d, { signal: ac.signal });
  const p = ensure(t, GEMMA, ctx, { onProgress: () => ac.abort() });
  await assert.rejects(p, (e) => e.code === 'aborted');
});

test('a stream that ends with the model not running throws load-failed', async () => {
  const d = device({ startLoads: false });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(ensure(t, GEMMA, ctx), (e) => e.code === 'load-failed' && e.message === 'kitchen could not load ' + GEMMA);
});

test('more than limitMs throws load-timeout', async () => {
  const d = device({ startChunks: [frame({ status: 'loading' })], startHang: true, startLoads: false });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(ensure(t, GEMMA, ctx, { limitMs: 30 }), (e) => e.code === 'load-timeout');
});

test('an error event in the load stream is load-failed with the device text through printable', async () => {
  const d = device({ startChunks: ['event: error\ndata: ' + JSON.stringify({ error: { message: 'no\u0007 memory' } }) + '\n\n'], startLoads: false });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(ensure(t, GEMMA, ctx), (e) => e.code === 'load-failed' && e.message.includes('no memory') && !e.message.includes('\u0007'));
});

test('a refused start (401) keeps its code', async () => {
  const d = device({ startStatus: 401, startChunks: ['{}'] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(ensure(t, GEMMA, ctx), (e) => e.code === 'key-rejected');
});

test('a start that the device answers with an error status is load-failed (UI message 8), with no status number in the message', async () => {
  const d = device({ startStatus: 500, startChunks: ['{}'] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(ensure(t, GEMMA, ctx), (e) => e.code === 'load-failed' && !/\b500\b/.test(e.message) && e.message.includes('kitchen could not load'));
});

test('streamChat loads the model first, then sends the chat', async () => {
  const d = device({ running: [TURBO] });
  const { t, ctx } = ctxOf(d);
  ctx.settings.values.askBeforeModelChange = 'always';
  const out = await chat(t, [user('hi')], P({ model: GEMMA }), ctx);
  const seq = paths(d.transport);
  assert.ok(seq.findIndex((p) => p.includes('start/stream')) < seq.indexOf('POST /chat/completions'));
  assert.equal(out.pop().model, GEMMA);
});

test('a declined load stops the chat before any chat request', async () => {
  const d = device();
  const { t, ctx } = ctxOf(d, { confirm: async () => false });
  ctx.settings.values.askBeforeModelChange = 'always';
  await assert.rejects(chat(t, [user('hi')], P({ model: GEMMA }), ctx), (e) => e.code === 'declined');
  assert.ok(!paths(d.transport).includes('POST /chat/completions'));
});

test('params.onModel is told the model as soon as it is chosen, before the load and the request', async () => {
  const d = device({ running: [TURBO] });
  const { t, ctx } = ctxOf(d);
  ctx.settings.values.askBeforeModelChange = 'always';
  const seen = [];
  await chat(t, [user('hi')], P({ model: GEMMA, onModel: (m) => seen.push([m, paths(d.transport).some((p) => p.includes('start/stream'))]) }), ctx);
  assert.deepEqual(seen, [[GEMMA, false]]);
});

// ---- the answer-text rule (PR 11 review F2): bidi overrides and control characters never leave streamChat ----

test('piece text, done.text and done.thinking are clean: a bidi override and an ESC go, \\n and \\t stay — source: answerText', async () => {
  const d = device({ chat: [reasoning('th\u202eink\u001b!'), piece('a\u202eb'), piece('\u001bc\nd'), piece('\te\u0007'), finish('stop'), DONE] });
  const { t, ctx } = ctxOf(d);
  const out = await chat(t, [user('hi')], P(), ctx);
  assert.deepEqual(out.filter((e) => e.type === 'piece').map((e) => e.text), ['ab', 'c\nd', '\te']);
  const done = out.at(-1);
  assert.equal(done.text, 'abc\nd\te');
  assert.equal(done.thinking, 'think!');
});

test('a piece that is only control characters is not yielded and does not count as an answer', async () => {
  const d = device({ chat: [piece('\u202e\u001b'), finish('stop'), DONE] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'empty');
});

test('an answer of reasoning only, with control characters in it, still throws reasoned-only', async () => {
  const d = device({ chat: [reasoning('\u202e'), reasoning('hmm'), finish('stop'), DONE] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'reasoned-only');
});
