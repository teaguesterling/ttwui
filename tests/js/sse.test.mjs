import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const { readSse } = loadScripts(['backends/sse.js']).backends.sse;

// A ReadableStream of the given byte chunks (strings are encoded as UTF-8).
function stream(chunks) {
  const enc = new TextEncoder();
  let i = 0;
  return new ReadableStream({
    pull(ctl) {
      if (i < chunks.length) { const c = chunks[i++]; ctl.enqueue(typeof c === 'string' ? enc.encode(c) : c); }
      else ctl.close();
    },
  });
}
async function all(body) {
  const out = [];
  for await (const ev of readSse(body)) out.push(ev);
  return out;
}

test('parses events across chunk edges', async () => {
  const text = 'data: {"a":1}\n\nevent: error\ndata: boom\n\ndata: [DONE]\n\n';
  for (let cut = 1; cut < text.length; cut++) {
    const got = await all(stream([text.slice(0, cut), text.slice(cut)]));
    assert.deepEqual(got, [
      { event: 'message', data: '{"a":1}' },
      { event: 'error', data: 'boom' },
      { event: 'message', data: '[DONE]' },
    ], 'cut at ' + cut);
  }
});

test('a multi-byte character split across two chunks is read whole', async () => {
  const bytes = new TextEncoder().encode('data: caf\u00e9\n\n');
  const at = bytes.indexOf(0xc3) + 1;   // inside the two-byte character
  const got = await all(stream([bytes.slice(0, at), bytes.slice(at)]));
  assert.deepEqual(got, [{ event: 'message', data: 'caf\u00e9' }]);
});

test('handles CRLF, also when the CR and the LF arrive in different chunks', async () => {
  const text = 'data: one\r\n\r\ndata: two\r\n\r\n';
  assert.deepEqual(await all(stream([text])), [
    { event: 'message', data: 'one' }, { event: 'message', data: 'two' }]);
  const at = text.indexOf('\r') + 1;
  assert.deepEqual(await all(stream([text.slice(0, at), text.slice(at)])), [
    { event: 'message', data: 'one' }, { event: 'message', data: 'two' }]);
});

test('joins multi-line data with a newline', async () => {
  assert.deepEqual(await all(stream(['data: a\ndata: b\ndata:c\n\n'])),
    [{ event: 'message', data: 'a\nb\nc' }]);
});

test('ignores comment lines', async () => {
  assert.deepEqual(await all(stream([': keep-alive\n\ndata: x\n: another\n\n'])),
    [{ event: 'message', data: 'x' }]);
});

test('does not stop at [DONE]: the caller does', async () => {
  const got = await all(stream(['data: [DONE]\n\ndata: after\n\n']));
  assert.equal(got.length, 2);
});

test('an event with a name and no data is still yielded (an error event must not vanish)', async () => {
  assert.deepEqual(await all(stream(['event: error\n\n'])), [{ event: 'error', data: '' }]);
});

test('an event cut off before its blank line is not yielded', async () => {
  assert.deepEqual(await all(stream(['data: a\n\ndata: half'])), [{ event: 'message', data: 'a' }]);
});

test('stopping early cancels the body', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    pull(ctl) { ctl.enqueue(new TextEncoder().encode('data: a\n\n')); },
    cancel() { cancelled = true; },
  });
  for await (const ev of readSse(body)) { assert.equal(ev.data, 'a'); break; }
  assert.equal(cancelled, true);
});
