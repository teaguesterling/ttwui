import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { loadScripts } from './load.mjs';
import { FILES, device, piece, reasoning, finish, DONE } from './fake-device.mjs';

// CISO F4 (PR 14 screen): which bidi controls may reach a person in an answer or in a name? Lead default: U+200E and U+200F stay
// (they are real in right-to-left text); every other bidi control is removed. Two classes, one test for each at every place
// where text of a device or a prompt is drawn: the answer (and its reasoning), a model id, a thread name.
globalThis.crypto = globalThis.crypto || webcrypto;   // Node 18 has no global crypto

const CLASSES = {
  'embeddings and overrides U+202A-202E': [0x202a, 0x202b, 0x202c, 0x202d, 0x202e],
  'isolates U+2066-2069': [0x2066, 0x2067, 0x2068, 0x2069],
};
const MARKS = '\u200e\u200f';   // LRM and RLM
const BIDI = /[\u202a-\u202e\u2066-\u2069]/;
const dirty = (cls) => 'a' + cls.map((c) => String.fromCharCode(c)).join('') + 'b';

function threadStore() {
  const map = new Map();
  return { map, async get(id) { return map.has(id) ? structuredClone(map.get(id)) : undefined; }, async put(id, t) { map.set(id, structuredClone(t)); } };
}
async function chatOnce(devOver, prompt) {
  const dev = device(devOver);
  const t = loadScripts([...FILES, 'tools/chat.js']);
  const threads = threadStore();
  const ctx = { transport: dev.transport, backend: { id: 'kitchen', name: 'kitchen' }, rules: t.rules, environ: {}, threads,
    settings: { values: { askBeforeModelChange: 'unload' }, async get(n) { return this.values[n]; } }, confirm: async () => true };
  const events = [];
  for await (const ev of t.tools.chat.run({ prompt, thread: 't1' }, ctx)) events.push(ev);
  return { events, thread: threads.map.get('t1') };
}

for (const [name, cls] of Object.entries(CLASSES)) {
  test('an answer: ' + name + ' are removed from the pieces and the stored record, U+200E and U+200F stay', async () => {
    const { events, thread } = await chatOnce({ chat: [piece(dirty(cls) + MARKS), finish('stop'), DONE] }, 'hi');
    const shown = events.filter((e) => e.type === 'piece').map((e) => e.text).join('');
    assert.equal(shown, 'ab' + MARKS);
    assert.equal(thread.records.at(-1).text, 'ab' + MARKS);
    assert.ok(!BIDI.test(JSON.stringify(thread)));
  });

  test('the reasoning of an answer: ' + name + ' are removed', async () => {
    const { events } = await chatOnce({ chat: [reasoning(dirty(cls)), piece('ok'), finish('stop'), DONE] }, 'hi');
    const done = events.find((e) => e.type === 'done');
    assert.equal(done.thinking, 'ab');
  });

  test('a thread name made from the first prompt: ' + name + ' are removed (a pasted prompt can carry them)', async () => {
    const { thread } = await chatOnce({}, dirty(cls) + ' question');
    assert.equal(thread.name, 'ab question');
  });

  test('a renamed thread: ' + name + ' are removed', async () => {
    const t = loadScripts(['rules/printable.js', 'ui/thread-list.js']);
    const store = threadStore();
    await store.put('t1', { id: 't1', name: 'x', records: [] });
    assert.equal(await t.ui.threadList.rename({ state: { threads: store } }, 't1', dirty(cls)), true);
    assert.equal(store.map.get('t1').name, 'ab');
  });

  test('a model id: ' + name + ' are removed from the listing', async () => {
    const t = loadScripts(['data.js', 'rules/resolve-model.js', 'rules/answer-text.js', 'backends/device.js', 'tools/models.js']);
    const evil = 'm' + dirty(cls);
    const transport = { async send(backend, req) {
      const body = { 'GET v1 /models': { data: [{ id: evil }] }, 'GET mgmt /models/': { data: { models: [{ model_id: evil, installed: true }] } },
        'GET mgmt /models/running': { data: { running: [], instances: { running: [] } } } }[req.method + ' ' + req.base + ' ' + req.path];
      return new Response(JSON.stringify(body || {}), { status: body ? 200 : 404 });
    } };
    const out = await t.tools.models.run({}, { transport, backend: { id: 'kitchen' }, rules: t.rules });
    assert.deepEqual(out.items.map((i) => i.id), ['mab']);
    assert.ok(!BIDI.test(JSON.stringify(out)));
  });
}
