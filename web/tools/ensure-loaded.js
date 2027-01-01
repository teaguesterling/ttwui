(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.tools = ns.tools || {});

  var DEFAULT_LIMIT_MS = 180000;

  function fail(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

  function isRunning(d, model) {
    if (!isObj(d)) return false;
    if (Array.isArray(d.running) && d.running.indexOf(model) >= 0) return true;
    var inst = isObj(d.instances) && Array.isArray(d.instances.running) ? d.instances.running : [];
    return inst.some(function (m) { return isObj(m) && m.model_id === model; });
  }

  // 'always' asks on every load; 'unload' (the default) only when the device will unload another model.
  // An unknown value asks.
  async function mustAsk(ctx, candidate) {
    var setting = ctx.settings ? await ctx.settings.get('askBeforeModelChange') : undefined;
    // No answer from the device is not leave to load: ask unless the device said that nothing needs to unload.
    if (setting === undefined || setting === null || setting === 'unload') return !(candidate && candidate.unload_required === false);
    return true;
  }

  // Makes `model` loaded. Source: ensure_service_model, Device.require_installed, _start_and_wait (bin/tiinylib.py @ 8bb899e).
  // opts: {limitMs, onProgress, listing}. `listing` is the answer of tools.models.run when the caller has one.
  async function ensureLoaded(model, ctx, opts) {
    opts = opts || {};
    var rules = ctx.rules || ns.rules;
    var deviceJson = ns.backends.device.deviceJson;
    var printable = ns.rules.printable;
    var listing = opts.listing || await ns.tools.models.run({}, ctx);
    var installed = listing.items.filter(function (i) { return i.installed; }).map(function (i) { return i.id; });
    var running = listing.items.filter(function (i) { return i.running; }).map(function (i) { return i.id; });
    var instances = listing.items.filter(function (i) { return i.running; })
      .map(function (i) { return { model_id: i.id, npu_usage: i.npuUsage }; });

    var candidate = null;
    if (running.indexOf(model) < 0 && installed.indexOf(model) >= 0) {
      try {
        candidate = await deviceJson(ctx, 'mgmt', '/models/' + encodeURIComponent(model) + '/unload_candidate');
      } catch (e) {
        if (e.code !== 'device-error') throw e;   // the device did not say: the notice says so
      }
    }
    var plan = rules.loadBeforeUse({ model: model, installed: installed, running: running, candidate: candidate, instances: instances });
    if (plan.action === 'none') return { loaded: true, notice: null };
    if (plan.action === 'refuse') throw fail('not-installed', plan.notice);

    if (await mustAsk(ctx, candidate)) {
      // The second argument is what the Confirm a load sheet names: the model, the device and the model the device will unload.
      var victim = candidate && candidate.unload_required && candidate.candidate && candidate.candidate.model_id;
      var info = { model: printable(model), device: printable(ctx.backend && (ctx.backend.name || ctx.backend.id) || 'the device'), unload: victim ? printable(victim) : null };
      var yes = typeof ctx.confirm === 'function' ? await ctx.confirm(plan.notice, info) : false;
      if (!yes) throw fail('declined', 'declined');
    }

    var limitMs = opts.limitMs || DEFAULT_LIMIT_MS;
    var sig = ctx.signal;
    if (sig && sig.aborted) throw fail('aborted', 'load stopped');
    var ac = new AbortController();
    var timedOut = false;
    if (sig) sig.addEventListener('abort', function () { ac.abort(); }, { once: true });
    var timer = setTimeout(function () { timedOut = true; ac.abort(); }, limitMs);
    var who = printable(ctx.backend && (ctx.backend.name || ctx.backend.id) || 'the device');
    var cannot = who + ' could not load ' + printable(model);
    try {
      var res = await deviceJson(ctx, 'mgmt', '/models/' + encodeURIComponent(model) + '/start/stream',
        { method: 'POST', raw: true, signal: ac.signal });
      for await (var ev of ns.backends.sse.readSse(res.body)) {
        if (ev.event === 'error') throw fail('load-failed', cannot + ': ' + errorText(ev.data, printable));
        if (ev.data === '[DONE]') break;
        if (opts.onProgress) {
          var p;
          try { p = JSON.parse(ev.data); } catch (e) { p = { text: ev.data }; }
          opts.onProgress(p);
        }
      }
      // Source: _start_and_wait. A stream that ends is not a loaded model: ask once.
      var now = await deviceJson(ctx, 'mgmt', '/models/running', { signal: ac.signal });
      if (!isRunning(now, model)) throw fail('load-failed', cannot);
    } catch (e) {
      if (timedOut) throw fail('load-timeout', who + ' did not report ' + printable(model) + ' loaded in time');
      if (sig && sig.aborted) throw fail('aborted', 'load stopped');
      if (e && e.code === 'device-error') throw fail('load-failed', cannot);   // a start the device refuses is a model that did not load (UI message 8)
      if (e && typeof e.code === 'string') throw e;
      throw fail('load-failed', cannot);
    } finally {
      clearTimeout(timer);
    }
    return { loaded: true, notice: plan.notice };
  }

  // The message of an error event: JSON {error: {message}} or {message}, else the text. Through printable, cut at 300.
  function errorText(data, printable) {
    var text = String(data);
    try {
      var o = JSON.parse(data);
      var e = isObj(o) ? (o.error !== undefined ? o.error : o) : o;
      text = typeof e === 'string' ? e : (isObj(e) && typeof e.message === 'string' ? e.message : text);
    } catch (x) { /* plain text */ }
    return printable(text).slice(0, 300) || 'the device reported an error';
  }

  g.ensureLoaded = { ensureLoaded: ensureLoaded };
})();
