import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadScripts, WEB } from './load.mjs';

// Layout rule: a page file only adds to globalThis.ttwui (design 5 note, plan "Classic-script layout").
const EXEMPT = new Set(['state/utote.classic.js', 'config.js']);

function pageFiles(dir, base = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, base), { withFileTypes: true })) {
    const rel = path.posix.join(base, e.name);
    if (e.isDirectory()) { if (rel !== 'state/src') out.push(...pageFiles(dir, rel)); }
    else if (e.name.endsWith('.js') && !EXEMPT.has(rel)) out.push(rel);
  }
  return out.sort();
}

test('each classic script adds only ttwui to the global object', () => {
  const files = pageFiles(WEB);
  for (const must of ['data.js', 'tools/schema.js', 'rules/scrub.js', 'rules/one-at-a-time.js']) {
    assert.ok(files.includes(must), 'the file list holds ' + must + ': ' + files.join(' '));   // a loop over nothing proves nothing
  }
  for (const f of files) {
    delete globalThis.ttwui;
    const before = new Set(Object.getOwnPropertyNames(globalThis));
    loadScripts([f]);
    const added = Object.getOwnPropertyNames(globalThis).filter((n) => !before.has(n));
    assert.deepEqual(added, ['ttwui'], f);
  }
});

test('the check can fail: a script that leaks a global is caught', () => {
  const before = new Set(Object.getOwnPropertyNames(globalThis));
  (0, eval)('var ttwuiLeakedForTest = 1;');
  const added = Object.getOwnPropertyNames(globalThis).filter((n) => !before.has(n));
  delete globalThis.ttwuiLeakedForTest;
  assert.ok(added.includes('ttwuiLeakedForTest'));
});
