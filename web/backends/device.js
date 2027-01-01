(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.backends = ns.backends || {});

  function fail(code, message, status) {
    var e = new Error(message);
    e.code = code;
    if (status !== undefined) e.status = status;
    return e;
  }

  // One call to the device through ctx.transport, answered as parsed JSON, or thrown as an Error with a code
  // that the Errors screen knows: key-rejected (401), device-locked (502: a locked device answers the model API
  // with 502, UI design, Errors), queue-full (429), unreachable, device-error (any other status, with .status).
  // timeout and aborted pass through from the transport. A message never holds the key or the body.
  // opts: {method = "GET", body, signal, timeoutMs, infer, raw}. With raw the Response comes back unread
  // (a stream), after the same status checks.
  async function deviceJson(ctx, base, path, opts) {
    opts = opts || {};
    var req = { base: base, method: opts.method || 'GET', path: path };
    if (opts.body !== undefined) req.body = opts.body;
    if (opts.infer) req.infer = true;
    if (opts.timeoutMs) req.timeoutMs = opts.timeoutMs;
    var signal = opts.signal || ctx.signal;
    if (signal) req.signal = signal;
    var who = ctx.backend && typeof ctx.backend.id === 'string' ? ctx.backend.id : 'the device';
    var res;
    try {
      res = await ctx.transport.send(ctx.backend, req);
    } catch (e) {
      if (e && typeof e.code === 'string') throw e;
      throw fail('unreachable', who + ' could not be reached');
    }
    if (res.status === 401) throw fail('key-rejected', who + ' rejected the key', 401);
    if (res.status === 502) {
      // ttwui-serve answers 502 with {"error":"upstream_unreachable"} when it cannot reach the device: that is not a locked device.
      var why = null;
      try { why = await res.clone().json(); } catch (e) { /* a device's 502 may have no JSON body */ }
      if (why && why.error === 'upstream_unreachable') throw fail('unreachable', who + ' could not be reached');
      throw fail('device-locked', who + ' is locked or not answering (502)', 502);
    }
    if (res.status === 429) throw fail('queue-full', who + ' is busy (429)', 429);
    if (!res.ok) throw fail('device-error', who + ' answered with status ' + res.status, res.status);
    if (opts.raw) return res;
    try {
      return await res.json();
    } catch (e) {
      throw fail('device-error', who + ' answered with a body that is not JSON', res.status);
    }
  }

  g.device = { deviceJson: deviceJson };
})();
