import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const { theme } = loadScripts(['ui/theme.js']).ui;
const root = () => {
  const a = {};
  return { a, setAttribute: (k, v) => { a[k] = v; }, innerHTML: '<p>unchanged</p>' };
};

test('the seven names are accepted', () => {
  for (const name of ['duck', 'deepfield', 'solarized', 'sepia', 'github', 'mono', 'contrast']) {
    const r = root();
    assert.equal(theme.apply(r, '?theme=' + name, undefined).theme, name);
    assert.equal(r.a['data-theme'], name);
  }
  assert.equal(theme.THEMES.length, 7);
});

test('an unknown theme falls back to deepfield; a stored theme is used when the query has none', () => {
  assert.equal(theme.apply(root(), '?theme=neon', undefined).theme, 'deepfield');
  assert.equal(theme.apply(root(), '', { theme: 'neon' }).theme, 'deepfield');
  assert.equal(theme.apply(root(), '', { theme: 'sepia' }).theme, 'sepia');
  assert.equal(theme.apply(root(), '?theme=duck', { theme: 'sepia' }).theme, 'duck');
});

test('mode accepts only light and dark from a query; stored mode also allows auto', () => {
  assert.equal(theme.apply(root(), '?mode=dark', undefined).mode, 'dark');
  assert.equal(theme.apply(root(), '?mode=light', { mode: 'dark' }).mode, 'light');
  assert.equal(theme.apply(root(), '?mode=auto', { mode: 'dark' }).mode, 'dark', 'auto is not a query value');
  assert.equal(theme.apply(root(), '', { mode: 'dark' }).mode, 'dark');
  assert.ok(['light', 'dark'].includes(theme.apply(root(), '', { mode: 'auto' }).mode), 'auto resolves to a real mode');
  assert.equal(theme.apply(root(), '?mode=sepia', undefined).mode, 'light');
});

test('auto follows the colour scheme of the browser', () => {
  globalThis.matchMedia = (q) => ({ matches: q.includes('dark') });
  try { assert.equal(theme.apply(root(), '', { mode: 'auto' }).mode, 'dark'); } finally { delete globalThis.matchMedia; }
});

test('a theme value of "<img src=x onerror=1>" is never copied into an attribute or into markup', () => {
  const r = root();
  const evil = '<img src=x onerror=1>';
  for (const q of ['?theme=' + evil + '&mode=' + evil, '?theme=' + encodeURIComponent(evil)]) {
    theme.apply(r, q, { theme: evil, mode: evil });
    assert.ok(['deepfield'].includes(r.a['data-theme']));
    assert.ok(['light', 'dark'].includes(r.a['data-mode']));
    assert.ok(!JSON.stringify(r.a).includes('<'));
  }
  assert.equal(r.innerHTML, '<p>unchanged</p>');
});
