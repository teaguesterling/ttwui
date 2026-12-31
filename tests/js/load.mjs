// Test helper (not a page file): loads classic page scripts into this process.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const WEB = path.join(ROOT, 'web');

// Resets globalThis.ttwui, runs each file (path relative to web/) in order.
export function loadScripts(paths) {
  globalThis.ttwui = {};
  for (const p of paths) {
    const file = path.join(WEB, p);
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
  }
  return globalThis.ttwui;
}

// The <script src> list of web/index.html, in order. [] before the page exists.
export function pageScripts() {
  const index = path.join(WEB, 'index.html');
  if (!fs.existsSync(index)) return [];
  const html = fs.readFileSync(index, 'utf8');
  return [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
}

// Reads every *.json file of a folder (tests only).
export function loadRecords(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}
