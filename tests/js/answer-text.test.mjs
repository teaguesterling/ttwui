import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const answerText = () => loadScripts(['rules/answer-text.js']).rules.answerText;

// PR 11 review F2. An answer needs its line breaks and tabs, so `printable` (which deletes both) cannot be used.
// This rule keeps \n and \t and removes what a screen, the clipboard or the next request must not carry.
test('the probe of the review: a bidi override and an ESC go, the newline and the tab stay', () => {
  assert.equal(answerText()('a\u202eb\u001bc\nd\te'), 'abc\nd\te');
});

test('\\n and \\t stay', () => {
  assert.equal(answerText()('line one\nline two\n\n\tindented'), 'line one\nline two\n\n\tindented');
});

const C0_OTHER = Array.from({ length: 0x20 }, (_, i) => i).filter((c) => c !== 0x0a && c !== 0x09);
test('every other C0 control is removed', () => {
  const f = answerText();
  for (const c of C0_OTHER) assert.equal(f('a' + String.fromCharCode(c) + 'b'), 'ab', 'U+' + c.toString(16));
});

test('DEL and every C1 control are removed', () => {
  const f = answerText();
  for (let c = 0x7f; c <= 0x9f; c++) assert.equal(f('a' + String.fromCharCode(c) + 'b'), 'ab', 'U+' + c.toString(16));
});

test('the bidi overrides U+202A-202E and the isolates U+2066-2069 are removed', () => {
  const f = answerText();
  for (const c of [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]) {
    assert.equal(f('a' + String.fromCharCode(c) + 'b'), 'ab', 'U+' + c.toString(16));
  }
});

test('carriage return is removed (a bare CR can overwrite a line on a terminal)', () => {
  assert.equal(answerText()('one\r\ntwo\rthree'), 'one\ntwothree');
});

test('letters, digits, punctuation, accents, CJK and emoji stay; a non-string is made a string', () => {
  const f = answerText();
  assert.equal(f('Qwen/Qwen3-8B caf\u00e9 \u6f22\u5b57 \ud83d\ude00 <b>x</b> `code`'), 'Qwen/Qwen3-8B caf\u00e9 \u6f22\u5b57 \ud83d\ude00 <b>x</b> `code`');
  assert.equal(f(0.3), '0.3');
});
