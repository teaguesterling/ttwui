import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { loadScripts, pageScripts, WEB } from './load.mjs';

function pageFiles(dir = WEB, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (path.relative(WEB, p) !== path.join('state', 'src')) pageFiles(p, out); } else if (e.name.endsWith('.js')) out.push(path.relative(WEB, p));
  }
  return out.sort();
}

test('index.html lists every web/**/*.js page file once (all but web/state/src/)', () => {
  const listed = pageScripts();
  assert.equal(new Set(listed).size, listed.length, 'a script is listed twice');
  assert.deepEqual([...listed].sort(), pageFiles());
});

test('no script tag has type or defer, and index.html holds no CSP meta', () => {
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  for (const tag of html.match(/<script[^>]*>/g)) assert.ok(!/\btype=|\bdefer\b|\basync\b/.test(tag), tag);
  assert.ok(!/Content-Security-Policy/i.test(html));
  assert.ok(!/<style|style=/.test(html), 'no inline style (style-src self)');
  assert.ok(!/rel="datastore-manifest"/.test(html));
});

test('config.js is first and csp.js is second', () => {
  assert.deepEqual(pageScripts().slice(0, 2), ['config.js', 'csp.js']);
});

test('each script loads with only the earlier ones present (a document stub, crypto set)', () => {
  globalThis.crypto = webcrypto;
  const added = [];
  const listeners = [];
  globalThis.document = { head: { appendChild: (m) => added.push(m) }, createElement: () => ({ setAttribute() {}, style: {} }), getElementById: () => { throw new Error('a script read the page at load'); }, addEventListener: (ev) => listeners.push(ev) };
  globalThis.location = { hash: '', search: '' };
  try {
    const list = pageScripts();
    for (let i = 1; i <= list.length; i++) {
      try { loadScripts(list.slice(0, i)); } catch (e) { assert.fail(list[i - 1] + ' did not load after only the earlier files: ' + e.message); }
    }
  } finally { delete globalThis.document; delete globalThis.location; }
  assert.ok(listeners.every((e) => e === 'DOMContentLoaded'), 'app.js starts work only on DOMContentLoaded');
});

test('app.js starts nothing without a document', () => {
  delete globalThis.document;
  const t = loadScripts(pageScripts());
  assert.equal(typeof t.app.boot, 'function');
});
