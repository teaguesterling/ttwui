import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

// classify and the texts need no document. render needs one, so it is tested in tests/page/test_errors.py.
const errors = () => loadScripts(['rules/printable.js', 'rules/answer-text.js', 'ui/shell.js', 'ui/errors.js']).ui.errors;
const EV = { device: 'kitchen', model: 'whisper-large', limit: 1200, next: 4800, unloaded: 'qwen3-vl-8b' };

// The codes that Tasks 15 to 19 throw, each with the layout number of its message (UI design, Errors; Errors.html).
const TABLE = [
  ['unreachable', 1], ['queue-full', 3], ['cut', 4], ['reasoned-only', 4], ['key-rejected', 5], ['wrong-passphrase', 6],
  ['stream', 7], ['timeout', 7], ['empty', 7], ['device-error', 7], ['load-failed', 8], ['load-timeout', 8], ['not-installed', 8],
  ['unknown-backend', 9], ['origins-missing', 9], ['not_initialized', 9], ['device-locked', 10],
];
for (const [code, id] of TABLE) {
  test('classify: code ' + code + ' is message ' + id, () => {
    const c = errors().classify({ code }, EV);
    assert.equal(c.id, id);
    assert.equal(c.device, 'kitchen');
  });
}

test('classify gives each of the ten ids, and a code it does not know still gets a message (7), never a raw one', () => {
  const e = errors();
  const ids = new Set(TABLE.map(([code]) => e.classify({ code }, EV).id));
  ids.add(e.classify({ code: 'unreachable' }, { ...EV, route: 'account', modelRouteAnswered: true }).id);
  assert.deepEqual([...ids].sort((x, y) => x - y), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(e.classify({ code: 'something-new' }, EV).id, 7);
  assert.equal(e.classify({}, EV).id, 7);
});

test('a declined load and a Stop are not errors: classify gives null', () => {
  const e = errors();
  assert.equal(e.classify({ code: 'declined' }, EV), null);
  assert.equal(e.classify({ code: 'aborted' }, EV), null);
});

// Layout Errors: "if a model route on the device answers and another route fails, show number 2. If both fail, show number 1."
test('1 versus 2 follows the layout rule', () => {
  const e = errors();
  assert.equal(e.classify({ code: 'unreachable' }, { ...EV, route: 'account', modelRouteAnswered: true }).id, 2);
  assert.equal(e.classify({ code: 'unreachable' }, { ...EV, route: 'system', modelRouteAnswered: true }).id, 2);
  assert.equal(e.classify({ code: 'unreachable' }, { ...EV, route: 'account', modelRouteAnswered: false }).id, 1);
  assert.equal(e.classify({ code: 'unreachable' }, { ...EV, route: 'account' }).id, 1, 'no proof that a model route answers');
  assert.equal(e.classify({ code: 'unreachable' }, { ...EV, route: 'model', modelRouteAnswered: true }).id, 1, 'the model route itself failed');
});

test('an https page and an http device that is not on this machine is message 2; a loopback device is not (the browser allows it)', () => {
  const e = errors();
  const page = { ...EV, route: 'model', pageSecure: true, deviceScheme: 'http' };
  assert.equal(e.classify({ code: 'unreachable' }, { ...page, deviceAddress: '192.0.2.7:8080' }).id, 2);
  assert.equal(e.classify({ code: 'unreachable' }, { ...page, deviceAddress: '127.0.0.1:8080' }).id, 1);
  assert.equal(e.classify({ code: 'unreachable' }, { ...page, deviceAddress: 'localhost' }).id, 1);
  assert.equal(e.classify({ code: 'unreachable' }, { ...page, deviceAddress: '192.0.2.7', pageSecure: false }).id, 1);
  assert.equal(e.classify({ code: 'unreachable' }, { ...page, deviceAddress: '192.0.2.7', deviceScheme: 'https' }).id, 1);
});

function allTexts(e, data) {
  const out = [];
  for (const [id, m] of Object.entries(e.MESSAGES)) {
    for (const variant of Object.keys(m.variants)) {
      const t = e.text(Number(id), variant, data);
      out.push({ id: Number(id), variant, all: [t.lead, t.body, ...t.actions.map((a) => a[1])].join(' | '), t });
    }
  }
  return out;
}

test('no message text holds a bare status number or a mode name', () => {
  const e = errors();
  for (const data of [EV, { device: 'kitchen' }, { ...EV, limit: 300, next: 1200 }]) {
    for (const x of allTexts(e, data)) {
      assert.ok(!/\b[1-5][0-9][0-9]\b/.test(x.all.replace(/\b(300|1200|4800)\b/g, '')), x.id + ' ' + x.variant + ': ' + x.all);
      assert.ok(!/\bmode\b|static|server mode|\bstatus\b/i.test(x.all), x.id + ' ' + x.variant + ': ' + x.all);
    }
  }
});

test('every message about a device names it, and every message has one next step (a button)', () => {
  const e = errors();
  for (const x of allTexts(e, EV)) {
    if (![6, 9].includes(x.id)) assert.ok(x.all.includes('kitchen'), x.id + ' ' + x.variant + ' does not name the device: ' + x.all);
    assert.ok(x.t.actions.length >= 1, x.id + ' has no next step');
  }
});

test('message 4 shows the limit in effect, not 512, and the next step raises it', () => {
  const e = errors();
  const t = e.text(4, '_', { device: 'kitchen', limit: 1200, next: 4800 });
  assert.ok(t.lead.includes('1200') && !t.lead.includes('512'), t.lead);
  assert.ok(t.actions[0][1].includes('4800'), t.actions[0][1]);
  assert.ok(e.text(4, 'reasoned', { device: 'kitchen', limit: 77, next: 308 }).lead.includes('77'));
});

test('continueTokens: four times the limit in effect, capped at 32768', () => {
  const e = errors();
  assert.equal(e.continueTokens(1200), 4800);
  assert.equal(e.continueTokens(512), 2048);
  assert.equal(e.continueTokens(20000), 32768);
  assert.equal(e.continueTokens(32768), 32768);
});

test('codeOfRecord: an error record gives its code, a cut answer gives cut when the level is error, a whole answer gives none', () => {
  const e = errors();
  assert.equal(e.codeOfRecord({ kind: 'error', code: 'stream' }), 'stream');
  assert.equal(e.codeOfRecord({ kind: 'error' }), 'error');
  assert.equal(e.codeOfRecord({ kind: 'answer', cut: true, options: { cutoff: 'error' } }), 'cut');
  assert.equal(e.codeOfRecord({ kind: 'answer', cut: true, options: { cutoff: 'warn' } }), null);
  assert.equal(e.codeOfRecord({ kind: 'answer', cut: false, options: { cutoff: 'error' } }), null);
  assert.equal(e.codeOfRecord({ kind: 'user' }), null);
});
