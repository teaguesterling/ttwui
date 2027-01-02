import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { loadScripts } from './load.mjs';
import { FILES, device } from './fake-device.mjs';

// CISO F17 (PR 17 screen): a thread name cut from the first prompt goes through `printable`, as a rename does. A pasted
// prompt can carry any invisible character; each class the screen lists must be gone from the name. LRM and RLM follow the
// rename rule: they are Cf, so `printable` removes them too (the answer text keeps them; the name does not).
globalThis.crypto = globalThis.crypto || webcrypto;   // Node 18 has no global crypto

const CLASSES = {
  'the Arabic letter mark U+061C': [0x061c],
  'zero width U+200B-200D': [0x200b, 0x200c, 0x200d],
  'the word joiner U+2060': [0x2060],
  'the byte order mark U+FEFF': [0xfeff],
  'tag characters U+E0041-E0043': [0xe0041, 0xe0042, 0xe0043],
  'line and paragraph separators U+2028, U+2029': [0x2028, 0x2029],
  'a newline': [0x0a],
  'LRM and RLM U+200E, U+200F': [0x200e, 0x200f],
};
const dirty = (cls) => 'a' + cls.map((c) => String.fromCodePoint(c)).join('') + 'b question';

async function nameFor(prompt) {
  const dev = device({});
  const t = loadScripts([...FILES, 'tools/chat.js']);
  const map = new Map();
  const threads = { async get(id) { return map.has(id) ? structuredClone(map.get(id)) : undefined; }, async put(id, th) { map.set(id, structuredClone(th)); } };
  const ctx = { transport: dev.transport, backend: { id: 'kitchen', name: 'kitchen' }, rules: t.rules, environ: {}, threads,
    settings: { values: { askBeforeModelChange: 'unload' }, async get(n) { return this.values[n]; } }, confirm: async () => true };
  for await (const ev of t.tools.chat.run({ prompt, thread: 't1' }, ctx)) void ev;
  return map.get('t1').name;
}

for (const [label, cls] of Object.entries(CLASSES)) {
  test('a thread name from the first prompt: ' + label + ' is removed, as in a rename', async () => {
    assert.equal(await nameFor(dirty(cls)), 'ab question');
  });
}

test('a thread name from a prompt of invisible characters only is New thread', async () => {
  assert.equal(await nameFor('\u200b\ufeff\u061c'), 'New thread');
});
