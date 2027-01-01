import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load.mjs';

const t = loadScripts(['rules/best-available.js']);
const best = t.rules.bestAvailable;
const dev = (id, o = {}) => ({ id, reachable: true, locked: false, running: [], npuFree: null, ...o });

test('a device with the model loaded beats one with more room', () => {
  const r = best({ model: 'm1', devices: [dev('a', { running: [], npuFree: 0.9 }), dev('b', { running: ['m1'], npuFree: 0.1 })] });
  assert.equal(r.device, 'b');
  assert.match(r.why, /loaded/);
});

test('with none loaded the device with the most room wins', () => {
  const r = best({ model: 'm1', devices: [dev('a', { npuFree: 0.2 }), dev('b', { npuFree: 0.7 }), dev('c', { npuFree: 0.4 })] });
  assert.equal(r.device, 'b');
  assert.match(r.why, /room/);
});

test('a tie goes to the first saved', () => {
  assert.equal(best({ model: 'm1', devices: [dev('a', { running: ['m1'] }), dev('b', { running: ['m1'] })] }).device, 'a');
  assert.equal(best({ model: 'm1', devices: [dev('a', { npuFree: 0.5 }), dev('b', { npuFree: 0.5 })] }).device, 'a');
  assert.equal(best({ model: null, devices: [dev('a'), dev('b')] }).device, 'a', 'no room figure for any device: the saved order decides');
});

test('a locked or unreachable device is never chosen', () => {
  const r = best({ model: 'm1', devices: [dev('a', { locked: true, running: ['m1'], npuFree: 1 }), dev('b', { reachable: false, running: ['m1'], npuFree: 1 }), dev('c', { npuFree: 0.1 })] });
  assert.equal(r.device, 'c');
});

test('no reachable device gives null', () => {
  assert.equal(best({ model: 'm1', devices: [dev('a', { reachable: false }), dev('b', { locked: true })] }).device, null);
  assert.equal(best({ model: 'm1', devices: [] }).device, null);
  assert.ok(best({ model: 'm1', devices: [] }).why.length > 0);
});

test('a device that reports no room figure ranks after one that does', () => {
  assert.equal(best({ model: null, devices: [dev('a', { npuFree: null }), dev('b', { npuFree: 0.05 })] }).device, 'b');
});
