// Test helper (not a test): a device behind a fake transport, with the shapes of tests/stub_device.py.
import { loadScripts } from './load.mjs';

export const FILES = ['data.js', 'rules/answer-cut.js', 'rules/load-before-use.js', 'rules/printable.js', 'rules/answer-text.js', 'rules/resolve-model.js',
  'rules/scrub.js', 'rules/think-fast.js', 'backends/sse.js', 'backends/device.js', 'tools/models.js',
  'tools/ensure-loaded.js', 'tools/stream-chat.js'];
export const KEY = 'test-key-kitchen-0000';
export const TURBO = 'Qwen/Qwen3.6-35B-A3B-Turbo';
export const GEMMA = 'google/gemma-4-26B-A4B-it';
export const BIG = 'big/model-x';
export const FIXED = 'think/fixed';
const enc = new TextEncoder();
const tick = () => new Promise((r) => setImmediate(r));

export const frame = (obj) => 'data: ' + JSON.stringify(obj) + '\n\n';
export const piece = (text) => frame({ choices: [{ delta: { content: text }, finish_reason: null }] });
export const reasoning = (text) => frame({ choices: [{ delta: { reasoning_content: text }, finish_reason: null }] });
export const finish = (reason) => frame({ choices: [{ delta: {}, finish_reason: reason }] });
export const DONE = 'data: [DONE]\n\n';
export const NORMAL = [piece('Hel'), piece('lo'), finish('stop'), DONE];

// Like fetch, the body errors with an AbortError when the request signal aborts.
export function sseResponse(chunks, { hang = false, status = 200, signal } = {}) {
  let i = 0;
  const body = new ReadableStream({
    start(ctl) {
      if (signal) signal.addEventListener('abort', () => { try { ctl.error(new DOMException('aborted', 'AbortError')); } catch (e) { /* closed */ } });
    },
    pull(ctl) {
      if (i < chunks.length) { ctl.enqueue(enc.encode(chunks[i++])); return; }
      if (hang) return new Promise(() => {});   // the stream stalls (released by cancel)
      ctl.close();
    },
  });
  return new Response(body, { status, headers: { 'Content-Type': 'text/event-stream' } });
}
export const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

// A device behind a fake transport: the shapes of tests/stub_device.py.
export function device(over = {}) {
  const st = {
    models: [TURBO, GEMMA, BIG, FIXED], running: [TURBO], thinking: { [FIXED]: { supported: true, toggleable: false, enabled_by_default: true } },
    chat: NORMAL, chatStatus: 200, chatHang: false, startChunks: [frame({ status: 'loading', progress: 0.5 }), DONE], startHang: false,
    startLoads: true, startStatus: 200, interruptStatus: 200, interrupted: [], ...over,
  };
  const calls = [];
  const transport = {
    calls,
    async send(backend, req) {
      calls.push({ backend, req });
      const key = req.method + ' ' + req.base + ' ' + req.path;
      if (key === 'GET v1 /models') return json({ object: 'list', data: st.models.map((id) => ({ id })) });
      if (key === 'GET mgmt /models/') {
        return json({ models: st.models.map((id) => ({ model_id: id, installed: true, ...(st.thinking[id] ? { thinking: st.thinking[id] } : {}) })) });
      }
      if (key === 'GET mgmt /models/running') {
        return json({ running: st.running, instances: { running: st.running.map((m) => ({ model_id: m, npu_usage: 0.3, status: 'running' })) } });
      }
      if (key === 'POST v1 /chat/completions') st.chatSignal = req.signal;
      if (key === 'POST v1 /chat/completions') return sseResponse(st.chat, { hang: st.chatHang, status: st.chatStatus, signal: req.signal });
      const m = /^\/models\/(.+)\/(unload_candidate|start\/stream|interrupt)$/.exec(req.path);
      if (m && req.base === 'mgmt') {
        const id = decodeURIComponent(m[1]);
        if (m[2] === 'unload_candidate' && req.method === 'GET') {
          const need = id === BIG;
          return json({ unload_required: need, npu_required: 0.6, npu_available: need ? 0.3 : 0.9,
            candidate: need ? { model_id: GEMMA } : null, target_model: { npu_usage: 0.6 } });
        }
        if (m[2] === 'interrupt' && req.method === 'POST') {
          st.interrupted.push({ id, aborted: st.chatSignal ? st.chatSignal.aborted : null });
          return json({ status: 'interrupted' }, st.interruptStatus);
        }
        if (m[2] === 'start/stream' && req.method === 'POST') {
          if (st.startLoads) st.running = st.running.concat([id]);
          return sseResponse(st.startChunks, { hang: st.startHang, status: st.startStatus, signal: req.signal });
        }
      }
      return new Response('{}', { status: 404 });
    },
  };
  return { st, transport };
}
export const paths = (transport) => transport.calls.map((c) => c.req.method + ' ' + c.req.path);
export const chatBody = (transport) => transport.calls.find((c) => c.req.path === '/chat/completions').req.body;

