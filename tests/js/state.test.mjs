import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { loadScripts, WEB } from './load.mjs';

const KEY = 'test-key-kitchen-0000';
const PASS = 'zxqjwvkp-test';          // fake passphrase, not on the block list
const SCRIPTS = ['data.js', 'state/blocklist.js', 'state/utote.classic.js', 'state/store.js'];

// The collections in which the account id and the Secret Key must never appear (security condition 1).
// A security review on the library's own `keyring` record changes this list, nothing else.
const CONDITION_1_COLLECTIONS = ['backends', 'threads', 'roles'];

function boot() {
  globalThis.crypto = webcrypto;
  const t = loadScripts(SCRIPTS);
  const U = t.state.utote;
  const provider = new U.LocalProvider(U.memoryBackend());
  return { t, U, provider, store: t.state.store };
}
async function fresh(opts = {}) {
  const b = boot();
  const state = await b.store.openState({ provider: b.provider, password: PASS, create: true, ...opts });
  return { ...b, state };
}
// Every stored value of the provider, as text.
async function dump(provider) {
  return JSON.stringify(await provider.backend.entries());
}
const ns = 'local/ttwui/this-browser';

test('a backend round-trips through put and get', async () => {
  const { state } = await fresh();
  const b = { id: 'kitchen', name: 'Kitchen', kind: 'device', scheme: 'http', address: '192.0.2.7:8080', key: KEY };
  await state.backends.put(b);
  assert.deepEqual(await state.backends.get('kitchen'), b);
  assert.deepEqual((await state.backends.list()).map((x) => x.id), ['kitchen']);
});

test('the memory backend holds no copy of the fake key, the address or the thread text in clear', async () => {
  const { state, provider } = await fresh();
  await state.backends.put({ id: 'kitchen', name: 'Kitchen', kind: 'device', scheme: 'http', address: '192.0.2.7:8080', key: KEY });
  await state.threads.put('t1', { name: 'secret thread name', device: 'kitchen', options: {}, records: [{ kind: 'user', text: 'secret prompt text' }] });
  const all = await dump(provider);
  for (const needle of [KEY, '192.0.2.7', 'secret prompt text', 'secret thread name']) assert.ok(!all.includes(needle), needle);
});

test('a wrong passphrase does not unlock, and the error does not hold it', async () => {
  const { provider, store } = await fresh();
  await assert.rejects(store.openState({ provider, password: 'wrong-passphrase-1' }), (e) => {
    assert.equal(e.code, 'wrong-passphrase');
    assert.ok(!e.message.includes('wrong-passphrase-1'));
    return true;
  });
});

test('the right passphrase opens the same data after a new page load', async () => {
  const { state, provider, U } = await fresh();
  await state.backends.put({ id: 'kitchen', name: 'K', kind: 'device', scheme: 'http', address: '192.0.2.7', key: KEY });
  const again = loadScripts(SCRIPTS);
  const s2 = await again.state.store.openState({ provider, password: PASS });
  assert.equal((await s2.backends.get('kitchen')).key, KEY);
  assert.ok(U);
});

test('settings are plain kv and an unset name gives its default', async () => {
  const { state, provider } = await fresh();
  assert.equal(await state.settings.get('theme'), 'deepfield');
  assert.equal(await state.settings.get('mode'), 'auto');
  assert.equal(await state.settings.get('lockMinutes'), 15);
  assert.equal(await state.settings.get('askBeforeModelChange'), 'unload');
  assert.equal(await state.settings.get('timeoutSeconds'), 60);
  assert.equal(await state.settings.get('maxTokens'), 1200);
  assert.equal(await state.settings.get('cutoff'), 'error');
  await state.settings.set('theme', 'sepia');
  assert.equal(await state.settings.get('theme'), 'sepia');
  assert.ok((await dump(provider)).includes('sepia'), 'kv is not sealed');
  await assert.rejects(state.settings.set('nonsense', 1), (e) => e.code === 'bad-setting');
});

test('threads are sealed too, roles are not sealed and hold only a model id', async () => {
  const { state, provider } = await fresh();
  await state.threads.put('t1', { name: 'n', device: 'best', options: {}, records: [] });
  assert.deepEqual((await state.threads.get('t1')).records, []);
  await state.roles.put('fast', 'google/gemma-3-4b');
  assert.deepEqual(await state.roles.list(), [{ role: 'fast', model: 'google/gemma-3-4b' }]);
  const rows = await provider.stored(ns);
  const role = rows.find((r) => r.collection === 'roles');
  assert.deepEqual(role.body, { model: 'google/gemma-3-4b' });
  assert.ok(rows.find((r) => r.collection === 'threads').body.sealed, 'a thread is an envelope');
});

test('remove deletes', async () => {
  const { state } = await fresh();
  await state.backends.put({ id: 'kitchen', name: 'K', kind: 'device', scheme: 'http', address: 'a.test', key: KEY });
  await state.backends.remove('kitchen');
  assert.equal(await state.backends.get('kitchen'), undefined);
  assert.deepEqual(await state.backends.list(), []);
});

test('lock, then get fails until the passphrase opens the store again', async () => {
  const { state, provider, store } = await fresh();
  await state.backends.put({ id: 'kitchen', name: 'K', kind: 'device', scheme: 'http', address: 'a.test', key: KEY });
  state.lock();
  await assert.rejects(state.backends.get('kitchen'), (e) => e.code === 'locked');
  await assert.rejects(state.settings.get('theme'), (e) => e.code === 'locked');
  const s2 = await store.openState({ provider, password: PASS });
  assert.equal((await s2.backends.get('kitchen')).key, KEY);
});

test('create:true sets the store up before the first backend put; a store that was never set up refuses to open (First run order)', async () => {
  const b = boot();
  await assert.rejects(b.store.openState({ provider: b.provider, password: PASS }), (e) => e.code === 'not-set-up');
  assert.equal(await b.store.hasAccount(b.provider), false);
  const state = await b.store.openState({ provider: b.provider, password: PASS, create: true });
  assert.equal(await b.store.hasAccount(b.provider), true);
  assert.equal(await state.hasKeys(), false);
  await state.backends.put({ id: 'kitchen', name: 'K', kind: 'device', scheme: 'http', address: 'a.test', key: KEY });
  assert.equal(await state.hasKeys(), true);
  await assert.rejects(b.store.openState({ provider: b.provider, password: PASS, create: true }), (e) => e.code === 'already-set-up');
});

test('the manifest has exactly the collections backends, threads, roles, meta and the keyring (collections rule, revised twice)', () => {
  const t = loadScripts(['data.js']);
  assert.deepEqual(Object.keys(t.data.manifest.needs.docs).sort(), ['backends', 'keyring', 'meta', 'roles', 'threads']);
  assert.equal(t.data.manifest.needs.docs.roles.sealed, false);
  for (const c of ['backends', 'threads', 'keyring', 'meta']) assert.notEqual(t.data.manifest.needs.docs[c].sealed, false, c);
  assert.deepEqual(t.data.manifest.needs.kv, {});
});

test('openState never calls fetch, and no fetch was tried and swallowed', async () => {
  let calls = 0;
  const saved = globalThis.fetch;
  globalThis.fetch = (...a) => { calls++; throw new Error('no network in state'); };
  try {
    const { state } = await fresh();
    await state.backends.put({ id: 'kitchen', name: 'K', kind: 'device', scheme: 'http', address: 'a.test', key: KEY });
    await state.threads.put('t1', { name: 'n', device: 'best', options: {}, records: [] });
    await state.settings.set('theme', 'mono');
    state.lock();
  } finally { globalThis.fetch = saved; }
  assert.equal(calls, 0, 'fetch was called ' + calls + ' time(s), even if a catch hid the throw');
});

test('provider.init and store.pin each receive the identical ttwui.data.manifest object', async () => {
  const b = boot();
  const manifest = b.t.data.manifest;
  const seen = [];
  const init = b.provider.init.bind(b.provider);
  b.provider.init = (n, m) => { seen.push(['init', m]); return init(n, m); };
  const pin = b.U.Store.prototype.pin;
  b.U.Store.prototype.pin = function (m) { seen.push(['pin', m]); return pin.call(this, m); };
  try { await b.store.openState({ provider: b.provider, password: PASS, create: true }); } finally { b.U.Store.prototype.pin = pin; }
  assert.ok(seen.some(([k]) => k === 'init') && seen.some(([k]) => k === 'pin'));
  for (const [k, m] of seen) assert.strictEqual(m, manifest, k + ' got a copy, not ttwui.data.manifest');
});

test('eraseAll empties every collection with no passphrase, the old passphrase opens nothing, a new create works (C3)', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i], get length() { return store.size; } };
  try {
    const { state, provider, store: st } = await fresh();
    await state.backends.put({ id: 'kitchen', name: 'K', kind: 'device', scheme: 'http', address: 'a.test', key: KEY });
    await state.threads.put('t1', { name: 'old', device: 'best', options: {}, records: [] });
    store.set('ds:local/ttwui/this-browser:roles/fast', '{"version":1}');   // the library caches a copy of a document here
    store.set('ds-writer:abc', 'x');
    await st.eraseAll(provider);
    assert.deepEqual(await provider.backend.entries(), []);
    assert.deepEqual([...store.keys()].filter((k) => k.startsWith('ds')), [], 'no version floor, right or cached document copy (ds-, ds:) is left');
    await assert.rejects(st.openState({ provider, password: PASS }), (e) => e.code === 'not-set-up');
    const s2 = await st.openState({ provider, password: PASS, create: true });
    assert.deepEqual(await s2.threads.list(), []);
    assert.deepEqual(await s2.backends.list(), []);
  } finally { delete globalThis.localStorage; }
});

// --- passphrase rules (owner: minimum 8 plus a block list; security condition 3) ---

test('checkPassphrase refuses 7 characters and accepts 8; the refusal does not hold the passphrase', () => {
  const { store } = boot();
  assert.throws(() => store.checkPassphrase('zxqjwvk'), (e) => e.code === 'short-passphrase' && !e.message.includes('zxqjwvk') && /8/.test(e.message));
  assert.equal(store.checkPassphrase('zxqjwvkp'), 'zxqjwvkp');
});

test('the minimum counts the typed passphrase after NFKC and trim: a combining sequence and outer spaces do not pad it', () => {
  const { store } = boot();
  const combining = 'e\u0301'.repeat(5);                  // ten code units, five characters after NFKC
  assert.equal(combining.length, 10);
  assert.throws(() => store.checkPassphrase(combining), (e) => e.code === 'short-passphrase');
  assert.throws(() => store.checkPassphrase('   zxqjwv   '), (e) => e.code === 'short-passphrase');
  assert.throws(() => store.checkPassphrase('\u3000\u3000zxqjwv\u3000\u3000'), (e) => e.code === 'short-passphrase');
  assert.equal(store.checkPassphrase('  zxqjwvkp  '), '  zxqjwvkp  ');
  assert.throws(() => store.checkPassphrase(''), (e) => e.code === 'short-passphrase');
  assert.throws(() => store.checkPassphrase(undefined), (e) => e.code === 'short-passphrase');
});

test('openState create:true with a 7-character passphrase throws short-passphrase and creates nothing', async () => {
  const b = boot();
  await assert.rejects(b.store.openState({ provider: b.provider, password: 'zxqjwvk', create: true }), (e) => e.code === 'short-passphrase');
  assert.deepEqual(await b.provider.backend.entries(), []);
  assert.equal(await b.store.hasAccount(b.provider), false);
});

test('every entry of the block list is refused, in any case, with outer spaces, and in full-width form', () => {
  const { t, store } = boot();
  const words = t.state.blocklist.words;
  assert.equal(words.length, 1000);
  assert.equal(new Set(words).size, 1000);
  for (const w of words) {
    for (const typed of [w, w.toUpperCase(), '  ' + w + ' ']) {
      assert.throws(() => store.checkPassphrase(typed), (e) => ['short-passphrase', 'common-passphrase'].includes(e.code), typed);
    }
  }
  // the ones long enough to pass the length check are refused for being on the list
  const long = words.filter((w) => [...w.normalize('NFKC').trim()].length >= 8);
  assert.ok(long.length > 100);
  for (const w of long) {
    assert.throws(() => store.checkPassphrase(w), (e) => e.code === 'common-passphrase', w);
    assert.throws(() => store.checkPassphrase('  ' + w.toUpperCase() + '\u3000'), (e) => e.code === 'common-passphrase', w);
  }
  const wide = [...'password'].map((c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).join('');
  assert.throws(() => store.checkPassphrase(wide), (e) => e.code === 'common-passphrase');
});

test('an 8-character word that is not on the list is accepted', () => {
  const { t, store } = boot();
  for (const w of ['quillbat', 'zxqjwvkp', 'mulberry', 'thicket9']) {
    assert.ok(!t.state.blocklist.words.includes(w), w + ' is on the list: pick another for the test');
    assert.equal(store.checkPassphrase(w), w);
  }
});

test('a refusal never echoes the typed text: not in the message, the code, or any property of the error', () => {
  const { store } = boot();
  for (const typed of ['iloveyou', 'sunshine', '12345', '  qwertyuiop ']) {
    try { store.checkPassphrase(typed); assert.fail('accepted ' + typed); } catch (e) {
      const seen = JSON.stringify(Object.getOwnPropertyNames(e).map((k) => String(e[k]))) + e.stack.split('\n')[0];
      assert.ok(!seen.toLowerCase().includes(typed.trim().toLowerCase()), typed);
    }
  }
});

test('the block list is a data file with a NOTICE that names the source and the licence', () => {
  const notice = fs.readFileSync(path.join(WEB, 'state', 'NOTICE-blocklist.md'), 'utf8');
  assert.match(notice, /SecLists/);
  assert.match(notice, /MIT/);
  assert.match(notice, /[0-9a-f]{40}/);
});

// --- Secret Key and account id (security condition 1 and 4) ---

test('condition 1: the account id and the Secret Key stay in kv; they are in no sealed collection and in no request body or header', async () => {
  const requests = [];
  const b = boot();
  const fetch0 = b.provider.fetch;
  b.provider.fetch = async (url, init = {}) => { requests.push({ url: String(url), method: init.method, body: init.body, headers: init.headers }); return fetch0(url, init); };
  const state = await b.store.openState({ provider: b.provider, password: PASS, create: true });
  await state.backends.put({ id: 'kitchen', name: 'K', kind: 'device', scheme: 'http', address: 'a.test', key: KEY });
  await state.threads.put('t1', { name: 'n', device: 'kitchen', options: {}, records: [] });
  await state.roles.put('fast', 'm');
  state.lock();
  await b.store.openState({ provider: b.provider, password: PASS });
  const kv = Object.fromEntries((await b.provider.backend.entries()).filter(([k]) => k.startsWith('kv:' + ns + ':')));
  const account = JSON.parse(kv['kv:' + ns + ':account']);
  const secret = JSON.parse(kv['kv:' + ns + ':secretKey']);
  assert.match(secret, /^DS1-/);
  assert.ok(account.length >= 20);
  // (a) no collection of the condition holds either value, in a key or a body
  const rows = await b.provider.stored(ns);
  for (const r of rows.filter((x) => CONDITION_1_COLLECTIONS.includes(x.collection))) {
    const text = JSON.stringify(r);
    assert.ok(!text.includes(account) && !text.includes(secret), r.collection + '/' + r.key);
  }
  // (b) the Secret Key is in the clear in no stored document at all (the keyring holds it only sealed)
  for (const r of rows) assert.ok(!JSON.stringify(r.body).includes(secret), r.collection);
  // (c) it never left the page: the Secret Key is in no request at all (URL, body or header), and the account id is in no
  // body or header of a request to a collection of the condition (it is in URL paths of the keyring, by design: security review)
  // The kv write of the account id and the Secret Key is the page's own unsealed copy, in this browser (the design); it is the one
  // request that holds them, and it goes to the in-page provider, not to a network.
  const kvWrites = requests.filter((q) => q.url.includes('/kv/'));
  for (const q of kvWrites) assert.ok(/\/kv\/(account|secretKey|setting\/.+)$/.test(q.url), 'an unexpected kv name: ' + q.url);
  for (const q of requests.filter((x) => !x.url.includes('/kv/'))) {
    assert.ok(!JSON.stringify([q.url, q.body, q.headers]).includes(secret), 'the Secret Key is in a request: ' + q.url);
    if (CONDITION_1_COLLECTIONS.some((c) => q.url.includes('/docs/' + c + '/') || q.url.endsWith('/docs/' + c))) {
      assert.ok(!JSON.stringify([q.url, q.body, q.headers]).includes(account), q.url);
    }
  }
  assert.ok(requests.length > 5);
});

test('condition 4: the account id and the Secret Key come from crypto.getRandomValues, and Math.random is not called', async () => {
  const b = boot();
  const sizes = [];
  const grv = webcrypto.getRandomValues.bind(webcrypto);
  const spy = { ...webcrypto, getRandomValues: (a) => { sizes.push(a.length); return grv(a); }, subtle: webcrypto.subtle, randomUUID: () => webcrypto.randomUUID() };
  globalThis.crypto = spy;
  let mathCalls = 0;
  const m = Math.random;
  Math.random = () => { mathCalls++; return m(); };
  try { await b.store.openState({ provider: b.provider, password: PASS, create: true }); } finally { Math.random = m; globalThis.crypto = webcrypto; }
  assert.ok(sizes.includes(20), 'the 20-byte Secret Key');
  assert.ok(sizes.includes(16), 'the 16-byte account id');
  assert.equal(mathCalls, 0);
});

test('condition 4: no Math.random in web/; the two allowed files hold one use each, the retry delay (security review)', () => {
  const ALLOWED = { 'state/src/adapter.js': 721, 'state/utote.classic.js': 729 };
  const hits = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else if (/\.(js|html)$/.test(e.name)) {
        const rel = path.relative(WEB, p).split(path.sep).join('/');
        fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => { if (line.includes('Math.random')) hits.push(rel + ':' + (i + 1)); });
      }
    }
  })(WEB);
  assert.deepEqual(hits.sort(), Object.entries(ALLOWED).map(([f, n]) => f + ':' + n).sort());
  for (const [f, n] of Object.entries(ALLOWED)) {
    const line = fs.readFileSync(path.join(WEB, f), 'utf8').split('\n')[n - 1];
    assert.ok(line.includes('setTimeout') && line.includes('Math.random'), f + ':' + n + ' is the retry delay');
  }
});


// --- the origins document (C): the origins of the saved devices, sealed, read before any device key ---

const ORIGIN = 'http://192.0.2.7:8080';
const dev = (id, address = '192.0.2.7:8080') => ({ id, name: id, kind: 'device', scheme: 'http', address, key: KEY });

function logged(b) {
  const log = [];
  const f = b.provider.fetch;
  b.provider.fetch = async (url, init = {}) => { log.push((init.method || 'GET') + ' ' + decodeURIComponent(String(url).replace('http://localhost', ''))); return f(url, init); };
  return log;
}

test('origins: a sealed document at meta/origins holds only scheme://address, never a key', async () => {
  const { state, provider } = await fresh();
  await state.backends.put(dev('kitchen'));
  await state.backends.put(dev('garage', '192.0.2.8:8080'));
  assert.deepEqual((await state.origins()).sort(), [ORIGIN, 'http://192.0.2.8:8080']);
  const row = (await provider.stored(ns)).find((r) => r.collection === 'meta');
  assert.equal(row.key, 'meta/origins', 'outside the backends/ prefix');
  assert.ok(row.body.sealed, 'an envelope');
  const all = await dump(provider);
  assert.ok(!all.includes('192.0.2.8') && !all.includes(KEY));
});

test('origins: no device id can collide with the origins key', async () => {
  const { state } = await fresh();
  await state.backends.put(dev('origins'));
  assert.deepEqual(await state.origins(), [ORIGIN]);
  assert.equal((await state.backends.get('origins')).id, 'origins');
});

test('origins: on put the origin is written first, then the backend; on remove the backend goes first, then the origin', async () => {
  const b = boot();
  const log = logged(b);   // before openState: the Store keeps the fetch it was made with
  const state = await b.store.openState({ provider: b.provider, password: PASS, create: true });
  log.length = 0;
  await state.backends.put(dev('kitchen'));
  const writes = log.filter((l) => /^(PUT|DELETE) /.test(l)).map((l) => (l.includes('/docs/meta/') ? 'meta' : l.includes('/docs/backends/') ? 'backends' : 'other'));
  assert.deepEqual(writes.filter((w) => w !== 'other'), ['meta', 'backends']);
  log.length = 0;
  await state.backends.remove('kitchen');
  const after = log.filter((l) => /^(PUT|DELETE) /.test(l)).map((l) => (l.includes('/docs/meta/') ? 'meta' : l.includes('/docs/backends/') ? 'backends' : 'other'));
  assert.deepEqual(after.filter((w) => w !== 'other'), ['backends', 'meta']);
  assert.deepEqual(await state.origins(), []);
});

test('origins: removing one of two devices that share an origin keeps the origin', async () => {
  const { state } = await fresh();
  await state.backends.put(dev('a'));
  await state.backends.put(dev('b'));
  await state.backends.remove('a');
  assert.deepEqual(await state.origins(), [ORIGIN]);
});

test('origins: reading them touches no backends/<id> document and no body of the backends collection', async () => {
  const b = boot();
  const state = await b.store.openState({ provider: b.provider, password: PASS, create: true });
  await state.backends.put(dev('kitchen'));
  state.lock();
  const log = logged(b);
  const s2 = await b.store.openState({ provider: b.provider, password: PASS });
  log.length = 0;
  s2.origins && (await s2.origins());
  assert.equal(await s2.hasBackends(), true);
  assert.deepEqual(log.filter((l) => l.includes('/docs/backends')).filter((l) => !/^GET \/ns\/[^?]*\/docs\/backends\?(?!.*bodies=1)/.test(l)), [], log.join('\n'));
});

test('origins: a missing document while backends exist reads as null, and the origins are not rebuilt from the keys', async () => {
  const b = boot();
  const state = await b.store.openState({ provider: b.provider, password: PASS, create: true });
  await state.backends.put(dev('kitchen'));
  state.lock();
  const rows = await b.provider.backend.entries();
  for (const [k] of rows) if (k.startsWith('doc:' + ns + ':meta:')) await b.provider.backend.delete(k);
  const s2 = await b.store.openState({ provider: b.provider, password: PASS });
  assert.equal(await s2.origins(), null);
  assert.equal(await s2.hasBackends(), true);
  assert.equal(await s2.origins(), null, 'still missing: nothing rebuilt it');
});

test('origins: no origins and no backends is an empty store, not an error', async () => {
  const { state } = await fresh();
  assert.equal(await state.origins(), null);
  assert.equal(await state.hasBackends(), false);
});

test('state has no bases(): the origins come from the sealed document only', async () => {
  const { state } = await fresh();
  assert.equal(state.backends.bases, undefined);
});

test('eraseAll deletes the ds-unlock and ds-pair databases too (best effort)', async () => {
  const deleted = [];
  globalThis.indexedDB = { deleteDatabase: (n) => { deleted.push(n); return {}; } };
  try {
    const { provider, store } = await fresh();
    deleted.length = 0;
    await store.eraseAll(provider);
  } finally { delete globalThis.indexedDB; }
  assert.deepEqual(deleted.sort(), ['ds-pair', 'ds-unlock']);
});

// F1: the test opens meta/origins through the same Store the page uses, and reads the decrypted document itself.
async function openedOriginsDoc(b) {
  let seen = null;
  const docs = b.U.Store.prototype.docs;
  b.U.Store.prototype.docs = function (...a) { seen = this; return docs.apply(this, a); };
  try {
    const state = await b.store.openState({ provider: b.provider, password: PASS, create: true });
    await state.backends.put(dev('kitchen'));
    await state.backends.put(dev('garage', '192.0.2.8:8080'));
    const doc = await seen.docs('meta').get('meta/origins');
    assert.ok(doc.exists);
    return doc.data();
  } finally { b.U.Store.prototype.docs = docs; }
}

test('origins: the decrypted meta/origins document has the one field origins, and every entry is scheme://host[:port] only', async () => {
  const data = await openedOriginsDoc(boot());
  assert.deepEqual(Object.keys(data), ['origins']);
  assert.equal(data.origins.length, 2);
  for (const o of data.origins) assert.match(o, /^https?:\/\/[^/?#@\s]+$/);
  assert.ok(!JSON.stringify(data).includes(KEY));
});


// --- Task 22: change the passphrase (re-seal), and a changed address drops the origin nobody uses any more ---

test('change passphrase re-seals: the old passphrase no longer opens the store and the new one opens the same data', async () => {
  const { state, provider, store } = await fresh();
  await state.backends.put(dev('kitchen'));
  await state.changePassphrase(PASS, 'mulberry-newer-1');
  await assert.rejects(store.openState({ provider, password: PASS }), (e) => e.code === 'wrong-passphrase');
  const again = await store.openState({ provider, password: 'mulberry-newer-1' });
  assert.equal((await again.backends.get('kitchen')).key, KEY);
});

test('change passphrase: a refused new passphrase changes nothing and the message does not hold it', async () => {
  const { state, provider, store } = await fresh();
  for (const [bad, code] of [['abc1234', 'short-passphrase'], ['trustno1', 'common-passphrase']]) {
    await assert.rejects(state.changePassphrase(PASS, bad), (e) => {
      assert.equal(e.code, code);
      assert.ok(!e.message.includes(bad), 'the refusal echoes the typed text');
      return true;
    });
  }
  const still = await store.openState({ provider, password: PASS });   // the old one still opens
  assert.ok(still);
});

test('change passphrase: a wrong old passphrase changes nothing and is not echoed', async () => {
  const { state, provider, store } = await fresh();
  await assert.rejects(state.changePassphrase('not-the-old-one-1', 'mulberry-newer-1'), (e) => {
    assert.equal(e.code, 'wrong-passphrase');
    assert.ok(!e.message.includes('not-the-old-one-1') && !e.message.includes('mulberry-newer-1'));
    return true;
  });
  assert.ok(await store.openState({ provider, password: PASS }));
  await assert.rejects(store.openState({ provider, password: 'mulberry-newer-1' }), (e) => e.code === 'wrong-passphrase');
});

test('change passphrase on a locked state is refused', async () => {
  const { state } = await fresh();
  state.lock();
  await assert.rejects(state.changePassphrase(PASS, 'mulberry-newer-1'), (e) => e.code === 'locked');
});

test('change a device address: the origin nobody uses any more leaves meta/origins, a shared one stays', async () => {
  const { state } = await fresh();
  await state.backends.put(dev('kitchen'));
  await state.backends.put(dev('garage', '192.0.2.8:8080'));
  await state.backends.change(dev('kitchen', '192.0.2.9:8080'));         // kitchen moves
  assert.deepEqual((await state.origins()).sort(), ['http://192.0.2.8:8080', 'http://192.0.2.9:8080']);
  await state.backends.change(dev('garage', '192.0.2.9:8080'));          // garage moves to where kitchen is
  assert.deepEqual(await state.origins(), ['http://192.0.2.9:8080']);
  await state.backends.change(dev('kitchen', '192.0.2.8:8080'));         // kitchen leaves; garage still uses .9
  assert.deepEqual((await state.origins()).sort(), ['http://192.0.2.8:8080', 'http://192.0.2.9:8080']);
});

test('change a device key only: the origins do not change', async () => {
  const { state } = await fresh();
  await state.backends.put(dev('kitchen'));
  await state.backends.change({ ...dev('kitchen'), key: 'test-key-kitchen-1111' });
  assert.deepEqual(await state.origins(), [ORIGIN]);
  assert.equal((await state.backends.get('kitchen')).key, 'test-key-kitchen-1111');
});
