import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const { checkAddress, checkKey } = loadScripts(['backends/address.js']).backends.address;
const FAKE_KEY = 'test-key-kitchen-0000';

// Same table as tests/py/test_serve_target.py (Task 4), minus the scheme: a backend address is host[:port].
const ACCEPTED = {
  'a host name': 'kitchen',
  'a host name and port': 'kitchen:8443',
  'IPv4 and port': '127.0.0.1:8080',
  'IPv6 and port': '[::1]:80',
  'IPv6 with a zone': '[fe80::1%eth0]:80',
  'a bare IPv6 address (as ttt check_address)': '::1',
  'a dotted name': 'kitchen.example.test',
  'port 65535': 'kitchen:65535',
};
const REJECTED = {
  'empty': '',
  'a scheme': 'http://kitchen',
  'an https scheme': 'https://kitchen:8443',
  'a leading //': '//kitchen',
  'a user part': 'user@kitchen',
  'a user and password': 'user:pw@kitchen',
  'a trailing slash': 'kitchen/',
  'a path': 'kitchen/v1',
  'a query': 'kitchen?x=1',
  'a fragment': 'kitchen#x',
  'port 0': 'kitchen:0',
  'port 65536': 'kitchen:65536',
  'port with a letter': 'kitchen:80a',
  'an empty port': 'kitchen:',
  'two hosts': 'kitchen, other',
  'a space': 'kit chen',
  'a header break': 'kitchen\r\nX-Evil: 1',
  'a trailing newline': 'kitchen\n',
  'a backslash': 'kitchen\\@evil',
  'an unclosed bracket': '[::1',
  'a bad IPv6 address': '[zzz]',
  'two double colons': '[1::2::3]',
  'too many IPv6 groups': '[1:2:3:4:5:6:7:8:9]',
  'a bad IPv6 zone': '[fe80::1%a b]:80',
  'longer than 255 characters': 'a'.repeat(256),
};

for (const [name, value] of Object.entries(ACCEPTED)) {
  test('checkAddress accepts ' + name, () => {
    assert.equal(checkAddress(value), value);
  });
}
for (const [name, value] of Object.entries(REJECTED)) {
  test('checkAddress refuses ' + name, () => {
    assert.throws(() => checkAddress(value), (e) => e instanceof Error && e.code === 'bad-address');
  });
}

test('checkAddress refuses a non-string', () => {
  assert.throws(() => checkAddress(undefined), (e) => e.code === 'bad-address');
  assert.throws(() => checkAddress(null), (e) => e.code === 'bad-address');
});

test('checkKey trims spaces and a newline — source: check_key', () => {
  assert.equal(checkKey('  ' + FAKE_KEY + ' \n'), FAKE_KEY);
});

test('checkKey refuses a control character without quoting the key', () => {
  const bad = FAKE_KEY + '\u0007';
  assert.throws(() => checkKey(bad), (e) => {
    return e.code === 'bad-key' && !e.message.includes(FAKE_KEY);
  });
  assert.throws(() => checkKey('test-key\u0000-kitchen'), (e) => e.code === 'bad-key');
});

test('checkKey refuses non-ASCII without quoting the key', () => {
  assert.throws(() => checkKey(FAKE_KEY + '\u00e9'), (e) => {
    return e.code === 'bad-key' && !e.message.includes(FAKE_KEY);
  });
});

test('checkKey refuses a "Bearer " prefix: the page adds the word itself', () => {
  assert.throws(() => checkKey('Bearer ' + FAKE_KEY), (e) => {
    return e.code === 'bad-key' && !e.message.includes(FAKE_KEY);
  });
  assert.throws(() => checkKey('bearer ' + FAKE_KEY), (e) => e.code === 'bad-key');
});

test('checkKey refuses an empty key and a non-string', () => {
  assert.throws(() => checkKey('   '), (e) => e.code === 'bad-key');
  assert.throws(() => checkKey(undefined), (e) => e.code === 'bad-key');
});

test('checkKey takes a key with an inner space as it is — only the ends are trimmed', () => {
  // inner spaces are printable ASCII; check_key accepts them
  assert.equal(checkKey('a b'), 'a b');
});
