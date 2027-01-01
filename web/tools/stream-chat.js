(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.tools = ns.tools || {});

  function fail(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

  // The text of an error event or error payload: {error: {message}}, {message} or plain text. Through printable.
  function errorText(data) {
    var text = typeof data === 'string' ? data : '';
    var o = data;
    if (typeof data === 'string') { try { o = JSON.parse(data); } catch (x) { o = null; } }
    if (isObj(o)) {
      var e = o.error !== undefined ? o.error : o;
      if (typeof e === 'string') text = e;
      else if (isObj(e) && typeof e.message === 'string') text = e.message;
      else if (typeof o.message === 'string') text = o.message;
    }
    return ns.rules.printable(text).slice(0, 300) || 'the device reported an error';
  }

  function isChatModel(id) {
    var roles = ns.data.roles;
    return roles.CHAT_ROLES.some(function (r) { return roles.ROLES[r].indexOf(id) >= 0; });
  }

  // Sends `messages` ([{role, content}]) to a model and yields the answer as it comes:
  //   {type: "scrubbed", names}  first, when a secret was cut out of a user message
  //   {type: "piece", text}      each part of the answer
  //   {type: "done", text, finishReason, cut, model, thinking}
  // params: the chat record's params (model, think, max_tokens, timeout, cutoff), plus optional onProgress (load
  // progress) and onModel (the model chosen).
  // Errors carry .code: stream, empty, reasoned-only, not-installed, declined, load-failed, load-timeout, aborted,
  // key-rejected, device-locked, queue-full, unreachable, timeout.
  async function* streamChat(messages, params, ctx) {
    params = params || {};
    var rules = ctx.rules || ns.rules;
    var sig = ctx.signal;

    // 1. The key, or any secret of the page's environment, never leaves in a message of the history (source: scrub).
    var environ = ctx.environ || {};
    var found = [];
    var sent = messages.map(function (m) {
      if (typeof m.content !== 'string') return { role: m.role, content: m.content };
      var r = rules.scrub(m.content, environ);
      r.found.forEach(function (n) { if (found.indexOf(n) < 0) found.push(n); });
      return { role: m.role, content: r.text };
    });
    if (found.length) yield { type: 'scrubbed', names: found.sort() };

    // 2. Think and limit (source: bin/ttt ask and chat).
    var mode = params.think === true ? 'think' : (params.think === false ? 'no-think' : 'default');
    var plan = rules.thinkFast({ mode: mode, command: 'chat', maxTokens: params.max_tokens });

    // 3. The model: the one asked for, else a loaded chat model, else the role of the mode.
    var listing = await ns.tools.models.run({}, ctx);
    var installed = listing.items.filter(function (i) { return i.installed; }).map(function (i) { return i.id; });
    var ropts = { aliases: ctx.roles || {}, label: ctx.backend && ctx.backend.id };
    var model;
    if (params.model) {
      model = rules.resolveModel(params.model, installed, ropts);
    } else {
      var loaded = listing.items.filter(function (i) { return i.running && i.installed && isChatModel(i.id); })[0];
      model = loaded ? loaded.id : rules.resolveModel(plan.role || 'fast', installed, ropts);
    }

    if (params.onModel) params.onModel(model);   // the view needs it for Stop, before a load can take minutes

    // 4. Load it (asks first when the setting says so).
    await ns.tools.ensureLoaded.ensureLoaded(model, ctx, { listing: listing, onProgress: params.onProgress });

    // 5. A model that cannot turn thinking off is sent no thinking field.
    var item = listing.items.filter(function (i) { return i.id === model; })[0];
    var fragment = item && item.thinking && item.thinking.toggleable === false ? {} : plan.fragment;
    var body = Object.assign({}, fragment, { model: model, messages: sent, stream: true, max_tokens: plan.maxTokens });

    // 6. The request. The transport ends the wait for the answer at timeoutMs; this ends the stream at timeoutMs
    //    after the answer began, and the signal of the caller ends it at once.
    var timeoutMs = Math.round((params.timeout || 60) * 1000);
    var ac = new AbortController();
    var timedOut = false;
    if (sig) {
      if (sig.aborted) throw fail('aborted', 'request aborted');
      sig.addEventListener('abort', function () { ac.abort(); }, { once: true });
    }
    var res = await ns.backends.device.deviceJson(ctx, 'v1', '/chat/completions',
      { method: 'POST', body: body, infer: true, timeoutMs: timeoutMs, raw: true, signal: ac.signal });
    var timer = setTimeout(function () { timedOut = true; ac.abort(); }, timeoutMs);

    var text = '';
    var thinking = '';
    var finishReason = null;
    var sawDone = false;
    try {
      for await (var ev of ns.backends.sse.readSse(res.body)) {
        if (ev.event === 'error') throw fail('stream', errorText(ev.data));
        if (ev.data === '[DONE]') { sawDone = true; break; }
        var obj;
        try { obj = JSON.parse(ev.data); } catch (x) { continue; }   // an empty or non-JSON data line is skipped (source: Device.stream)
        if (isObj(obj) && obj.error !== undefined && obj.error !== null) throw fail('stream', errorText(obj));
        var choice = isObj(obj) && Array.isArray(obj.choices) ? obj.choices[0] : null;
        if (!isObj(choice)) continue;
        var delta = isObj(choice.delta) ? choice.delta : (isObj(choice.message) ? choice.message : {});
        // Device text reaches the screen, the clipboard, the store and the next request only through answerText (PR 11 F2).
        if (typeof delta.reasoning_content === 'string') thinking += rules.answerText(delta.reasoning_content);
        var clean = typeof delta.content === 'string' ? rules.answerText(delta.content) : '';
        if (clean) {
          text += clean;
          yield { type: 'piece', text: clean };
        }
        if (choice.finish_reason) finishReason = choice.finish_reason;
      }
    } catch (e) {
      if (timedOut) throw fail('timeout', 'the device did not finish the answer in time');
      if (sig && sig.aborted) throw fail('aborted', 'request aborted');
      if (e && typeof e.code === 'string') throw e;
      throw fail('stream', 'the connection to the device dropped before the answer ended');   // UI message 7
    } finally {
      clearTimeout(timer);
    }

    // 7. A stream that did not end the device's way is an error, not a short answer (source: Device.stream).
    if (!sawDone && !finishReason) throw fail('stream', 'the stream ended before the device finished the answer');
    if (!text) {
      if (thinking) throw fail('reasoned-only', 'the model reasoned but wrote no answer: give more tokens or use an Instruct model');   // source: Device.ask
      throw fail('empty', 'the model sent no answer');
    }
    var cut = rules.answerCut({ level: params.cutoff, finishReason: finishReason, hasContent: true, limit: plan.maxTokens });
    yield { type: 'done', text: text, finishReason: finishReason, cut: cut, model: model, thinking: thinking };
  }

  g.streamChat = { streamChat: streamChat };
})();
