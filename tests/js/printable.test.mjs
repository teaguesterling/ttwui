import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const printable = () => loadScripts(['rules/printable.js']).rules.printable;

// Same classes as rules/load-before-use.js: Cc, Cf, Zl, Zp, Co, Cn — source: printable.
const CASES = { Cc: '\u0007', 'Cc (newline)': '\n', Cf: '\u202e', 'Cf (zero width)': '\u200b', Zl: '\u2028', Zp: '\u2029', Co: '\ue000', Cn: '\u0378' };
for (const [name, ch] of Object.entries(CASES)) {
  test('class ' + name + ' is removed — source: printable', () => {
    assert.equal(printable()('a' + ch + 'b'), 'ab');
  });
}

test('letters, digits, spaces, accents, CJK and emoji stay; a non-string is made a string', () => {
  const p = printable();
  assert.equal(p('Qwen/Qwen3-8B caf\u00e9 \u6f22\u5b57 \ud83d\ude00'), 'Qwen/Qwen3-8B caf\u00e9 \u6f22\u5b57 \ud83d\ude00');
  assert.equal(p(0.3), '0.3');
  assert.equal(p(null), 'null');
});
