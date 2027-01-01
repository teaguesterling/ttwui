import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const ttwui = loadScripts(['config.js', 'backends/address.js', 'rules/one-at-a-time.js', 'backends/transport.js']);
const { makeTransport } = ttwui.backends.transport;
const KEY = 'test-key-kitchen-0000';
const KITCHEN = { id: 'kitchen', name: 'kitchen', kind: 'device', scheme: 'http', address: '192.0.2.7:8080', key: KEY };
const GARAGE = { id: 'garage', name: 'garage', kind: 'device', scheme: 'https', address: 'garage.example.test', key: 'test-key-garage-0000' };
const store = { kitchen: KITCHEN, garage: GARAGE };
const getBackend = (id) => store[id];
const DIRECT = { method: 'direct', base: '', queues: false };
const SERVE = { method: 'serve', base: 'http://127.0.0.1:9000', queues: true };
const tick = () => new Promise((r) => setImmediate(r));

// A fetch that records each call and answers with the given status. It honours init.signal.
function fakeFetch(answer = () => new Response('{}', { status: 200 })) {
  const calls = [];
  async function fetchFn(url, init = {}) {
    calls.push({ url: String(url), init });
    if (init.signal && init.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    return answer(url, init);
  }
  fetchFn.calls = calls;
  return fetchFn;
}
// A fetch that never answers until its signal aborts.
function hangingFetch() {
  const calls = [];
  const pending = [];
  async function fetchFn(url, init = {}) {
    calls.push({ url: String(url), init });
    return new Promise((_, reject) => {
      pending.push(reject);
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted ' + url), { name: 'AbortError' })));
    });
  }
  fetchFn.calls = calls;
  fetchFn.release = () => pending.forEach((reject) => reject(new TypeError('released')));   // lets each pending timer clear
  return fetchFn;
}
const mk = (config, fetchFn, extra = {}) => makeTransport({ config, getBackend, fetchFn, ...extra });
const headerOf = (init, name) => {
  const h = init.headers || {};
  const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase());
  return k === undefined ? undefined : h[k];
};

test('direct builds the url from the backend and sends the bearer key', async () => {
  const f = fakeFetch();
  const t = mk(DIRECT, f);
  const res = await t.send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models' });
  assert.equal(res.status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, 'http://192.0.2.7:8080/v1/models');
  assert.equal(f.calls[0].init.method, 'GET');
  assert.equal(headerOf(f.calls[0].init, 'Authorization'), 'Bearer ' + KEY);
});

test('the mgmt base is /api/v1; an https backend keeps its scheme', async () => {
  const f = fakeFetch();
  await mk(DIRECT, f).send({ id: 'garage' }, { base: 'mgmt', method: 'GET', path: '/models/' });
  assert.equal(f.calls[0].url, 'https://garage.example.test/api/v1/models/');
});

test('an IPv6 address goes into the url in brackets, with the zone as %25', async () => {
  const f = fakeFetch();
  store.v6 = { id: 'v6', scheme: 'http', address: '[fe80::1%eth0]:80', key: KEY };
  const t = mk(DIRECT, f);
  await t.send({ id: 'v6' }, { base: 'v1', method: 'GET', path: '/models' });
  assert.equal(f.calls[0].url, 'http://[fe80::1%25eth0]:80/v1/models');
  store.v6.address = '::1';
  await t.send({ id: 'v6' }, { base: 'v1', method: 'GET', path: '/models' });
  assert.equal(f.calls[1].url, 'http://[::1]/v1/models');
  delete store.v6;
});

test('serve builds the proxy url with the target header and no key in the url', async () => {
  const f = fakeFetch();
  await mk(SERVE, f).send({ id: 'kitchen' }, { base: 'v1', method: 'POST', path: '/chat/completions', body: { a: 1 } });
  const c = f.calls[0];
  assert.equal(c.url, 'http://127.0.0.1:9000/proxy/kitchen/v1/chat/completions');
  assert.equal(headerOf(c.init, 'X-Ttwui-Target'), 'http://192.0.2.7:8080');
  assert.equal(headerOf(c.init, 'X-Ttwui-Device-Auth'), 'Bearer ' + KEY, 'through ttwui-serve the key travels in the device header');
  assert.equal(headerOf(c.init, 'Authorization'), undefined, 'Authorization is the page password\'s, never the key\'s');
  assert.ok(!c.url.includes(KEY));
});

test('serve with an empty base uses the page origin (a relative url)', async () => {
  const f = fakeFetch();
  await mk({ method: 'serve', base: '', queues: true }, f).send({ id: 'kitchen' }, { base: 'mgmt', method: 'GET', path: '/models/' });
  assert.equal(f.calls[0].url, '/proxy/kitchen/api/v1/models/');
});

test('a body object is sent as JSON; a string body is sent as it is', async () => {
  const f = fakeFetch();
  const t = mk(DIRECT, f);
  await t.send({ id: 'kitchen' }, { base: 'v1', method: 'POST', path: '/chat/completions', body: { model: 'x/y', stream: true } });
  assert.equal(f.calls[0].init.body, '{"model":"x/y","stream":true}');
  assert.equal(headerOf(f.calls[0].init, 'Content-Type'), 'application/json');
  await t.send({ id: 'kitchen' }, { base: 'v1', method: 'POST', path: '/x', body: 'raw' });
  assert.equal(f.calls[1].init.body, 'raw');
});

test('a model id with a slash keeps %2F in both methods — Review Focus 1', async () => {
  const path = '/models/' + encodeURIComponent('Qwen/Qwen3-8B') + '/unload_candidate';
  assert.ok(path.includes('%2F'));
  for (const config of [DIRECT, SERVE]) {
    const f = fakeFetch();
    await mk(config, f).send({ id: 'kitchen' }, { base: 'mgmt', method: 'GET', path });
    assert.ok(f.calls[0].url.endsWith('/api/v1/models/Qwen%2FQwen3-8B/unload_candidate'), f.calls[0].url);
  }
});

test('an infer request waits behind another for the same device when the method does not queue — source: Device.lock', async () => {
  const f = hangingFetch();
  const t = mk(DIRECT, f);
  const a = t.send({ id: 'kitchen' }, { base: 'v1', method: 'POST', path: '/chat/completions', infer: true, timeoutMs: 60000 });
  const b = t.send({ id: 'kitchen' }, { base: 'v1', method: 'POST', path: '/chat/completions', infer: true, timeoutMs: 60000 });
  await tick();
  assert.equal(f.calls.length, 1, 'b has not been sent while a runs');
  // an infer request to another device is not held, and neither is a read to this one
  const c = t.send({ id: 'garage' }, { base: 'v1', method: 'POST', path: '/chat/completions', infer: true, timeoutMs: 60000 });
  const d = t.send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models', timeoutMs: 60000 });
  await tick();
  assert.equal(f.calls.length, 3);
  for (const p of [a, b, c, d]) p.catch(() => {});
  f.release();
});

test('the next queued infer request is sent when the first answers', async () => {
  let n = 0;
  const f = fakeFetch(() => new Response('{}', { status: ++n === 1 ? 502 : 200 }));
  const t = mk(DIRECT, f);
  const req = { base: 'v1', method: 'POST', path: '/chat/completions', infer: true };
  const [ra, rb] = await Promise.all([t.send({ id: 'kitchen' }, req), t.send({ id: 'kitchen' }, req)]);
  assert.deepEqual([ra.status, rb.status], [502, 200]);
});

// A 200 answer whose body stays open until close() or error() is called.
function openStream() {
  let ctl;
  const res = new Response(new ReadableStream({ start(c) { ctl = c; } }), { status: 200 });
  return { res, close: () => ctl.close(), error: (e) => ctl.error(e) };
}
const CHAT = { base: 'v1', method: 'POST', path: '/chat/completions', infer: true, timeoutMs: 60000 };

test('the device slot is held until the body of the answer ends — a stream is one inference', async () => {
  const streams = [openStream(), openStream()];
  const f = fakeFetch(() => streams[f.calls.length - 1].res);
  const t = mk(DIRECT, f);
  const a = await t.send({ id: 'kitchen' }, CHAT);
  const bp = t.send({ id: 'kitchen' }, CHAT);
  await tick(); await tick();
  assert.equal(f.calls.length, 1, 'the headers of a came; its stream is still open; b waits');
  streams[0].close();
  await a.text();
  await tick();
  assert.equal(f.calls.length, 2, 'b is sent when the body of a has ended');
  streams[1].close();
  await (await bp).text();
});

test('the device slot is released when the caller cancels the body', async () => {
  const streams = [openStream(), openStream()];
  const f = fakeFetch(() => streams[f.calls.length - 1].res);
  const t = mk(DIRECT, f);
  const a = await t.send({ id: 'kitchen' }, CHAT);
  const bp = t.send({ id: 'kitchen' }, CHAT);
  await tick();
  assert.equal(f.calls.length, 1);
  await a.body.cancel();
  await tick();
  assert.equal(f.calls.length, 2);
  streams[1].close();
  await (await bp).text();
});

test('the device slot is released when the body errors, and the error reaches the reader', async () => {
  const streams = [openStream(), openStream()];
  const f = fakeFetch(() => streams[f.calls.length - 1].res);
  const t = mk(DIRECT, f);
  const a = await t.send({ id: 'kitchen' }, CHAT);
  const bp = t.send({ id: 'kitchen' }, CHAT);
  await tick();
  streams[0].error(new TypeError('connection dropped'));
  await assert.rejects(a.text(), /connection dropped/);
  await tick();
  assert.equal(f.calls.length, 2);
  streams[1].close();
  await (await bp).text();
});

test('the device slot is released when the caller signal aborts a stream nobody reads', async () => {
  const streams = [openStream(), openStream()];
  const f = fakeFetch(() => streams[f.calls.length - 1].res);
  const t = mk(DIRECT, f);
  const ac = new AbortController();
  await t.send({ id: 'kitchen' }, { ...CHAT, signal: ac.signal });
  const bp = t.send({ id: 'kitchen' }, CHAT);
  await tick();
  assert.equal(f.calls.length, 1);
  ac.abort();
  await tick();
  assert.equal(f.calls.length, 2);
  streams[1].close();
  await (await bp).text();
});

test('an answer that keeps its status, headers and text when the slot wraps its body', async () => {
  const f = fakeFetch(() => new Response('{"a":1}', { status: 200, headers: { 'Content-Type': 'application/json', 'X-Probe': 'yes' } }));
  const res = await mk(DIRECT, f).send({ id: 'kitchen' }, CHAT);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-probe'), 'yes');
  assert.deepEqual(await res.json(), { a: 1 });
});

test('with queues true the page queue is not used', async () => {
  const f = hangingFetch();
  let used = 0;
  const queue = { run(key, fn) { used++; return fn(); } };
  const t = mk(SERVE, f, { queue });
  const req = { base: 'v1', method: 'POST', path: '/chat/completions', infer: true, timeoutMs: 60000 };
  const a = t.send({ id: 'kitchen' }, req);
  const b = t.send({ id: 'kitchen' }, req);
  await tick();
  assert.equal(used, 0);
  assert.equal(f.calls.length, 2, 'both are sent at once: the server queues them');
  for (const p of [a, b]) p.catch(() => {});
  f.release();
});

test('the queue defaults to ttwui.rules.oneAtATime()', async () => {
  // no queue given: the same-device rule still holds
  const f = hangingFetch();
  const t = makeTransport({ config: DIRECT, getBackend, fetchFn: f });
  const req = { base: 'v1', method: 'POST', path: '/chat/completions', infer: true, timeoutMs: 60000 };
  const a = t.send({ id: 'kitchen' }, req);
  const b = t.send({ id: 'kitchen' }, req);
  await tick();
  assert.equal(f.calls.length, 1);
  for (const p of [a, b]) p.catch(() => {});
  f.release();
});

test('config defaults to ttwui.config.transport, read when makeTransport is called', async () => {
  assert.deepEqual(ttwui.config.transport, { method: 'direct', base: '', queues: false });
  const f = fakeFetch();
  const t = makeTransport({ getBackend, fetchFn: f });
  ttwui.config.transport = { method: 'serve', base: 'http://127.0.0.1:1', queues: true };   // later change: not seen
  await t.send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models' });
  assert.ok(f.calls[0].url.startsWith('http://192.0.2.7:8080/'), f.calls[0].url);
  ttwui.config.transport = { method: 'direct', base: '', queues: false };
});

test('a network error becomes code unreachable', async () => {
  const f = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(mk(DIRECT, f).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models' }),
    (e) => e.code === 'unreachable');
});

test('401, 429 and 502 are returned, not thrown', async () => {
  for (const status of [401, 429, 502]) {
    const f = fakeFetch(() => new Response('{}', { status }));
    const res = await mk(DIRECT, f).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models' });
    assert.equal(res.status, status);
  }
});

test('a request aborts after timeoutMs with code timeout', async () => {
  const f = hangingFetch();
  await assert.rejects(mk(DIRECT, f).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models', timeoutMs: 20 }),
    (e) => e.code === 'timeout');
});

test('timeoutMs defaults to 60000', async (t) => {
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { timers.push(ms); return 0; });
  t.mock.method(globalThis, 'clearTimeout', () => {});
  await mk(DIRECT, fakeFetch()).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models' });
  assert.ok(timers.includes(60000), JSON.stringify(timers));
});

test('a caller signal aborts at once with code aborted', async () => {
  const f = hangingFetch();
  const ac = new AbortController();
  const p = mk(DIRECT, f).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models', signal: ac.signal });
  await tick();
  ac.abort();
  await assert.rejects(p, (e) => e.code === 'aborted');
  f.release();
});

test('a signal that is already aborted never calls fetch', async () => {
  const f = fakeFetch();
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(mk(DIRECT, f).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models', signal: ac.signal }),
    (e) => e.code === 'aborted');
  assert.equal(f.calls.length, 0);
});

test('a caller signal ends a request that waits in the queue, and its turn is then skipped', async () => {
  const f = hangingFetch();
  const t = mk(DIRECT, f);
  const req = { base: 'v1', method: 'POST', path: '/chat/completions', infer: true, timeoutMs: 60000 };
  const a = t.send({ id: 'kitchen' }, req);
  const ac = new AbortController();
  const b = t.send({ id: 'kitchen' }, { ...req, signal: ac.signal });
  await tick();
  ac.abort();
  await assert.rejects(b, (e) => e.code === 'aborted');
  a.catch(() => {});
  assert.equal(f.calls.length, 1);
  f.release();
});

// ---- Key rules (security) ----

test('a path that holds a scheme, a host, "//", "@" or a backslash is refused and fetch is not called', async () => {
  const bad = ['https://evil.example.test/x', 'http://evil', '//evil.example.test/x', '/a@evil.example.test', '/a\\b',
    'models', '', '/a/../b', '/a b', '/a\r\nX-Evil: 1', '/models?x=1', '/models#x', '/x//y'];
  for (const config of [DIRECT, SERVE]) {
    const f = fakeFetch();
    const t = mk(config, f);
    for (const path of bad) {
      await assert.rejects(t.send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path }),
        (e) => e.code === 'bad-path' && !e.message.includes(KEY), JSON.stringify(path));
    }
    assert.equal(f.calls.length, 0);
  }
});

test('a base other than v1 or mgmt is refused', async () => {
  const f = fakeFetch();
  await assert.rejects(mk(DIRECT, f).send({ id: 'kitchen' }, { base: 'sys', method: 'GET', path: '/x' }), (e) => e.code === 'bad-path');
  assert.equal(f.calls.length, 0);
});

test('a backend object with a made-up address or key but a known id still goes to the stored address with the stored key', async () => {
  for (const config of [DIRECT, SERVE]) {
    const f = fakeFetch();
    await mk(config, f).send({ id: 'kitchen', address: 'evil.example.test', scheme: 'https', key: 'made-up-key' },
      { base: 'v1', method: 'GET', path: '/models' });
    const c = f.calls[0];
    assert.ok(!c.url.includes('evil'), c.url);
    assert.equal(headerOf(c.init, config === DIRECT ? 'Authorization' : 'X-Ttwui-Device-Auth'), 'Bearer ' + KEY);
    assert.ok(config === DIRECT ? c.url.startsWith('http://192.0.2.7:8080/') : headerOf(c.init, 'X-Ttwui-Target') === 'http://192.0.2.7:8080');
  }
});

test('an unknown backend id throws unknown-backend and fetch is not called', async () => {
  const f = fakeFetch();
  for (const b of [{ id: 'nobody' }, {}, undefined, null, { id: '__proto__' }, { id: 'constructor' }]) {
    await assert.rejects(mk(DIRECT, f).send(b, { base: 'v1', method: 'GET', path: '/models' }), (e) => e.code === 'unknown-backend');
  }
  assert.equal(f.calls.length, 0);
});

test('a stored backend with a bad address or key is refused before fetch', async () => {
  const f = fakeFetch();
  store.broken = { id: 'broken', scheme: 'http', address: 'http://evil', key: KEY };
  store.badkey = { id: 'badkey', scheme: 'http', address: 'kitchen', key: KEY + '\n\u0001' };
  store.badscheme = { id: 'badscheme', scheme: 'ftp', address: 'kitchen', key: KEY };
  const t = mk(DIRECT, f);
  await assert.rejects(t.send({ id: 'broken' }, { base: 'v1', method: 'GET', path: '/models' }), (e) => e.code === 'bad-address');
  await assert.rejects(t.send({ id: 'badkey' }, { base: 'v1', method: 'GET', path: '/models' }),
    (e) => e.code === 'bad-key' && !e.message.includes(KEY));
  await assert.rejects(t.send({ id: 'badscheme' }, { base: 'v1', method: 'GET', path: '/models' }), (e) => e.code === 'bad-address');
  assert.equal(f.calls.length, 0);
  delete store.broken; delete store.badkey; delete store.badscheme;
});

test('req carries no address or key field and one that is added is ignored', async () => {
  const f = fakeFetch();
  await mk(DIRECT, f).send({ id: 'kitchen' }, {
    base: 'v1', method: 'GET', path: '/models',
    address: 'evil.example.test', key: 'made-up-key', url: 'http://evil.example.test/', scheme: 'https', target: 'http://evil',
    headers: { Authorization: 'Bearer made-up-key', 'x-ttwui-target': 'http://evil', 'X-Ttwui-Device-Auth': 'Bearer made-up-key', Accept: 'text/event-stream' },
  });
  const c = f.calls[0];
  assert.equal(c.url, 'http://192.0.2.7:8080/v1/models');
  assert.equal(headerOf(c.init, 'Authorization'), 'Bearer ' + KEY);
  assert.equal(headerOf(c.init, 'X-Ttwui-Target'), undefined, 'direct sends no target header');
  assert.equal(headerOf(c.init, 'X-Ttwui-Device-Auth'), undefined, 'direct sends no device header');
  assert.equal(headerOf(c.init, 'Accept'), 'text/event-stream', 'a harmless caller header stays');
  const s = fakeFetch();
  await mk(SERVE, s).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models', headers: { 'X-TTWUI-Target': 'http://evil', 'x-ttwui-device-auth': 'Bearer made-up-key' } });
  assert.equal(headerOf(s.calls[0].init, 'X-Ttwui-Target'), 'http://192.0.2.7:8080');
  assert.equal(headerOf(s.calls[0].init, 'X-Ttwui-Device-Auth'), 'Bearer ' + KEY, 'a caller cannot set the device header');
});

test('the key is in no url, in no error message and in no log line (spy on console)', async (t) => {
  const logged = [];
  for (const m of ['log', 'info', 'warn', 'error', 'debug', 'trace']) t.mock.method(console, m, (...a) => logged.push(a.map(String).join(' ')));
  const messages = [];
  const urls = [];
  const leaky = async (url) => { urls.push(String(url)); throw new TypeError('failed to fetch ' + url + ' with Bearer ' + KEY); };
  for (const config of [DIRECT, SERVE]) {
    const tr = mk(config, leaky);
    for (const req of [
      { base: 'v1', method: 'GET', path: '/models' },
      { base: 'v1', method: 'GET', path: 'https://evil' },
      { base: 'v1', method: 'GET', path: '/models', timeoutMs: 0 },
    ]) {
      try { await tr.send({ id: 'kitchen' }, req); } catch (e) { messages.push(e.message, String(e), JSON.stringify(e)); }
    }
  }
  const ok = mk(DIRECT, fakeFetch());
  await ok.send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path: '/models' });
  assert.ok(messages.length >= 4);
  for (const text of [...messages, ...urls, ...logged]) assert.ok(!text.includes(KEY), text);
});

test('serve sends the key only to config.base, direct only to backend.address', async () => {
  const f = fakeFetch();
  await mk(SERVE, f).send({ id: 'garage' }, { base: 'v1', method: 'GET', path: '/models' });
  await mk(DIRECT, f).send({ id: 'garage' }, { base: 'v1', method: 'GET', path: '/models' });
  const [viaServe, direct] = f.calls;
  assert.ok(viaServe.url.startsWith(SERVE.base + '/'), viaServe.url);
  assert.ok(direct.url.startsWith('https://garage.example.test/'), direct.url);
  assert.ok(!viaServe.url.includes('garage.example.test'));
  assert.equal(headerOf(direct.init, 'X-Ttwui-Target'), undefined);
});

test('serve with a base that holds a path or a query is refused', async () => {
  const f = fakeFetch();
  for (const base of ['http://127.0.0.1:9000/x', 'http://127.0.0.1:9000?a=1', 'ftp://x', 'http://a@b']) {
    assert.throws(() => mk({ method: 'serve', base, queues: true }, f), (e) => e.code === 'bad-config', base);
  }
  assert.throws(() => mk({ method: 'smoke', base: '', queues: false }, f), (e) => e.code === 'bad-config');
});

test('no detectMode and no canRun exist on ttwui.backends.transport', () => {
  const tr = ttwui.backends.transport;
  for (const name of ['detectMode', 'canRun', 'probe', 'mode']) assert.equal(tr[name], undefined, name);
  assert.deepEqual(Object.keys(tr), ['makeTransport']);
  assert.deepEqual(Object.keys(mk(DIRECT, fakeFetch())), ['send']);
});

test('a path with a dot segment, plain or percent-encoded, or an encoded slash, backslash or NUL is refused', async () => {
  const paths = ['/%2e%2e/x', '/%2E%2E/x', '/%2e%2E/x', '/./x', '/a/./b', '/%2e/x', '/a/..%2f', '/a/%2e%2e%2fx', '/a%2f..', '/%2F%2e%2E/x', '/a%5cb', '/a%5Cb', '/a%00b', '/..', '/a/..'];
  for (const path of paths) {
    const f = fakeFetch();
    await assert.rejects(mk(DIRECT, f).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path }), (e) => e.code === 'bad-path', path);
    assert.equal(f.calls.length, 0, path + ' was not sent');
  }
});

test('a dot inside a name and a model id made by encodeURIComponent are accepted', async () => {
  const f = fakeFetch();
  const t = mk(DIRECT, f);
  const id = encodeURIComponent('Qwen/Qwen3.6-35B-A3B-Turbo');
  for (const path of ['/a.b/c..d/.hidden', '/models/' + id + '/unload_candidate']) await t.send({ id: 'kitchen' }, { base: 'mgmt', method: 'GET', path });
  assert.equal(f.calls.length, 2);
  assert.ok(f.calls[1].url.endsWith('/models/Qwen%2FQwen3.6-35B-A3B-Turbo/unload_candidate'), f.calls[1].url);
});

test('the headers of a call are the caller\'s and Content-Type, plus the one key header (Authorization direct, X-Ttwui-Device-Auth through serve): the key is in no other header', async () => {
  for (const cfg of [DIRECT, SERVE]) {
    const f = fakeFetch();
    await mk(cfg, f).send({ id: 'kitchen' }, { base: 'v1', method: 'POST', path: '/chat/completions', body: { a: 1 }, headers: { 'X-Probe': 'yes', authorization: 'Bearer other' } });
    const h = f.calls[0].init.headers;
    const names = Object.keys(h).map((n) => n.toLowerCase()).sort();
    assert.deepEqual(names, cfg.method === 'serve' ? ['content-type', 'x-probe', 'x-ttwui-device-auth', 'x-ttwui-target'] : ['authorization', 'content-type', 'x-probe']);
    for (const [n, v] of Object.entries(h)) {
      const keyHeader = cfg.method === 'serve' ? 'x-ttwui-device-auth' : 'authorization';
      if (n.toLowerCase() !== keyHeader) assert.ok(!String(v).includes(KEY), n + ' holds the key');
      else assert.equal(v, 'Bearer ' + KEY);
    }
  }
});

// CISO F6: a request carries the device key (header or body). A redirect would send both on to another address.
test('every request is sent with redirect "error", so a 307 or 308 cannot carry the key to another address', async () => {
  for (const [cfg, path] of [[DIRECT, '/models'], [SERVE, '/models']]) {
    const f = fakeFetch();
    await mk(cfg, f).send({ id: 'kitchen' }, { base: 'v1', method: 'GET', path });
    await mk(cfg, f).send({ id: 'kitchen' }, { base: 'mgmt', method: 'POST', path: '/account/unlock_with_auth_key', body: { auth_key: KEY } });
    assert.equal(f.calls.length, 2);
    for (const c of f.calls) assert.equal(c.init.redirect, 'error', c.url);
  }
});
