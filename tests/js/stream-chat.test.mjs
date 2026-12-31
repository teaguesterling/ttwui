import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const FILES = ['data.js', 'rules/answer-cut.js', 'rules/load-before-use.js', 'rules/printable.js', 'rules/resolve-model.js',
  'rules/scrub.js', 'rules/think-fast.js', 'backends/sse.js', 'backends/device.js', 'tools/models.js',
  'tools/ensure-loaded.js', 'tools/stream-chat.js'];
const load = () => loadScripts(FILES);
const KEY = 'test-key-kitchen-0000';
const TURBO = 'Qwen/Qwen3.6-35B-A3B-Turbo';
const GEMMA = 'google/gemma-4-26B-A4B-it';
const BIG = 'big/model-x';
const FIXED = 'think/fixed';
const enc = new TextEncoder();
const tick = () => new Promise((r) => setImmediate(r));

const frame = (obj) => 'data: ' + JSON.stringify(obj) + '\n\n';
const piece = (text) => frame({ choices: [{ delta: { content: text }, finish_reason: null }] });
const reasoning = (text) => frame({ choices: [{ delta: { reasoning_content: text }, finish_reason: null }] });
const finish = (reason) => frame({ choices: [{ delta: {}, finish_reason: reason }] });
const DONE = 'data: [DONE]\n\n';
const NORMAL = [piece('Hel'), piece('lo'), finish('stop'), DONE];

// Like fetch, the body errors with an AbortError when the request signal aborts.
function sseResponse(chunks, { hang = false, status = 200, signal } = {}) {
  let i = 0;
  const body = new ReadableStream({
    start(ctl) {
      if (signal) signal.addEventListener('abort', () => { try { ctl.error(new DOMException('aborted', 'AbortError')); } catch (e) { /* closed */ } });
    },
    pull(ctl) {
      if (i < chunks.length) { ctl.enqueue(enc.encode(chunks[i++])); return; }
      if (hang) return new Promise(() => {});   // the stream stalls (released by cancel)
      ctl.close();
    },
  });
  return new Response(body, { status, headers: { 'Content-Type': 'text/event-stream' } });
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

// A device behind a fake transport: the shapes of tests/stub_device.py.
function device(over = {}) {
  const st = {
    models: [TURBO, GEMMA, BIG, FIXED], running: [TURBO], thinking: { [FIXED]: { supported: true, toggleable: false, enabled_by_default: true } },
    chat: NORMAL, chatStatus: 200, chatHang: false, startChunks: [frame({ status: 'loading', progress: 0.5 }), DONE], startHang: false,
    startLoads: true, startStatus: 200, ...over,
  };
  const calls = [];
  const transport = {
    calls,
    async send(backend, req) {
      calls.push({ backend, req });
      const key = req.method + ' ' + req.base + ' ' + req.path;
      if (key === 'GET v1 /models') return json({ object: 'list', data: st.models.map((id) => ({ id })) });
      if (key === 'GET mgmt /models/') {
        return json({ models: st.models.map((id) => ({ model_id: id, installed: true, ...(st.thinking[id] ? { thinking: st.thinking[id] } : {}) })) });
      }
      if (key === 'GET mgmt /models/running') {
        return json({ running: st.running, instances: { running: st.running.map((m) => ({ model_id: m, npu_usage: 0.3, status: 'running' })) } });
      }
      if (key === 'POST v1 /chat/completions') return sseResponse(st.chat, { hang: st.chatHang, status: st.chatStatus, signal: req.signal });
      const m = /^\/models\/(.+)\/(unload_candidate|start\/stream)$/.exec(req.path);
      if (m && req.base === 'mgmt') {
        const id = decodeURIComponent(m[1]);
        if (m[2] === 'unload_candidate' && req.method === 'GET') {
          const need = id === BIG;
          return json({ unload_required: need, npu_required: 0.6, npu_available: need ? 0.3 : 0.9,
            candidate: need ? { model_id: GEMMA } : null, target_model: { npu_usage: 0.6 } });
        }
        if (m[2] === 'start/stream' && req.method === 'POST') {
          if (st.startLoads) st.running = st.running.concat([id]);
          return sseResponse(st.startChunks, { hang: st.startHang, status: st.startStatus, signal: req.signal });
        }
      }
      return new Response('{}', { status: 404 });
    },
  };
  return { st, transport };
}
const paths = (transport) => transport.calls.map((c) => c.req.method + ' ' + c.req.path);
const chatBody = (transport) => transport.calls.find((c) => c.req.path === '/chat/completions').req.body;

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

test('a data event that is not JSON throws code stream', async () => {
  const d = device({ chat: ['data: {"choices": [\n\n'] });
  const { t, ctx } = ctxOf(d);
  await assert.rejects(chat(t, [user('hi')], P(), ctx), (e) => e.code === 'stream');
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
