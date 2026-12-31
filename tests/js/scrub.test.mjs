import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const T = () => loadScripts(['data.js', 'rules/scrub.js']);
const scrub = (...a) => T().rules.scrub(...a);

test('a secret value is replaced by its name — source: scrub', () => {
  const r = scrub('the key is test-key-kitchen-0000 ok', { KITCHEN_KEY: 'test-key-kitchen-0000' });
  assert.deepEqual(r, { text: 'the key is [KITCHEN_KEY] ok', found: ['KITCHEN_KEY'] });
  const all = scrub('a-secret-value-1 and a-secret-value-1', { MY_SECRET: 'a-secret-value-1' });
  assert.equal(all.text, '[MY_SECRET] and [MY_SECRET]');
});

test('values shorter than 8 stay — source: SECRET_MIN', () => {
  const r = scrub('pw is abc1234', { MY_PASSWORD: 'abc1234' });
  assert.deepEqual(r, { text: 'pw is abc1234', found: [] });
  assert.equal(scrub('x 12345678 y', { MY_PASSWORD: '12345678' }).text, 'x [MY_PASSWORD] y');
});

test('longest value is replaced first', () => {
  const env = { A_KEY: 'abcdefgh', B_KEY: 'abcdefghijkl' };
  const r = scrub('see abcdefghijkl here', env);
  assert.equal(r.text, 'see [B_KEY] here');
  assert.deepEqual(r.found, ['B_KEY']);     // A_KEY no longer appears in the text
});

test('name matching is case-insensitive globbing — source: secret_name', () => {
  const v = 'value-long-enough';
  for (const name of ['api_key', 'Github_Token', 'db_PASSWORD', 'x_dsn', 'slack_webhook_url', 'my-credential-x', 'tiiny_auth_key']) {
    assert.deepEqual(scrub('a ' + v, { [name]: v }).found, [name], name);
  }
  for (const name of ['HOME', 'PATH_LIST', 'DSN_X', 'MONKEYS']) {
    // *KEY* matches MONKEYS: that is the glob; HOME and DSN_X are not matched
    const found = scrub('a ' + v, { [name]: v }).found;
    assert.deepEqual(found, name === 'MONKEYS' ? ['MONKEYS'] : [], name);
  }
});

test('TTT_ names are never secrets — source: secret_name', () => {
  const v = 'value-long-enough';
  assert.deepEqual(scrub(v, { TTT_KEY_FILE: v, TL_TOKEN_PATH: v }), { text: v, found: [] });
  assert.deepEqual(scrub(v, { ttt_key: v }).found, ['ttt_key']);   // the prefix test is case-sensitive, as in ttt
});

test('URL password is hidden and reported — source: URL_PASSWORD', () => {
  const r = scrub('go to https://bob:hunter22@example.test/x and ftp://al:pw@h', {});
  assert.equal(r.text, 'go to https://bob:[password]@example.test/x and ftp://al:[password]@h');
  assert.deepEqual(r.found, ['a-password-in-a-URL']);
  assert.deepEqual(scrub('https://example.test:8080/x', {}).found, []);
});

test('found is sorted', () => {
  const env = { Z_KEY: 'zzzzzzzz-1', A_TOKEN: 'aaaaaaaa-1', M_SECRET: 'mmmmmmmm-1' };
  const r = scrub('zzzzzzzz-1 aaaaaaaa-1 mmmmmmmm-1 https://u:pass@h/', env);
  assert.deepEqual(r.found, ['A_TOKEN', 'M_SECRET', 'Z_KEY', 'a-password-in-a-URL']);
});

test('scrub-names.json holds the 13 patterns — source: SECRET_NAMES', () => {
  const n = T().data.scrubNames;
  assert.equal(n.patterns.length, 13);
  assert.deepEqual(n.patterns.slice(0, 3), ['TIINY_AUTH_KEY', '*KEY*', '*TOKEN*']);
  assert.deepEqual(n.ownPrefixes, ['TTT_', 'TL_']);
  assert.equal(n.min, 8);
  assert.equal(n.source, 'TTt 8bb899e bin/tiinylib.py SECRET_NAMES');
});

test('names may be passed in place of the packed ones', () => {
  const names = { patterns: ['*ONLY*'], ownPrefixes: [], min: 3, source: 'test' };
  const r = scrub('abc here', { MY_ONLY: 'abc', MY_KEY: 'zzzzzzzzz' }, names);
  assert.deepEqual(r, { text: '[MY_ONLY] here', found: ['MY_ONLY'] });
});
