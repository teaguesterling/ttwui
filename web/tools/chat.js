(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.tools = ns.tools || {});

  // Threads that hold a not-recorded exchange, kept for the life of the page: id -> {thread, persisted}.
  // Everything else is read from ctx.threads. A fresh page starts empty, so a reload drops these exchanges.
  var LIVE = Object.create(null);
  // The request in flight for each backend: id -> {ac, model}. One at a time per device (source: Device.lock).
  var ACTIVE = Object.create(null);
  var epoch = 0;   // forget() moves it on: a run that began before it does not write LIVE

  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  function fail(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }

  function newId() {
    var b = globalThis.crypto.getRandomValues(new Uint8Array(6));   // random values come only from crypto.getRandomValues
    return 'thread-' + Date.now().toString(36) + '-' + Array.prototype.map.call(b, function (x) { return (x % 36).toString(36); }).join('');
  }

  // The thread to continue: a copy of the stored one, or the in-memory one when it holds a not-recorded exchange,
  // or a new one. A rename in the store wins over the memory; a thread deleted from the store is not brought back.
  async function loadThread(id, ctx) {
    var stored = ctx.threads ? await ctx.threads.get(id) : null;
    var live = LIVE[id];
    if (live && stored) return { thread: Object.assign(copy(stored), { records: live.thread.records }), persisted: true };
    if (live && !live.persisted) return live;
    if (live) delete LIVE[id];
    if (stored) return { thread: copy(stored), persisted: true };
    return { thread: { id: id, name: 'New thread', device: ctx.backend && ctx.backend.id, options: null, records: [] }, persisted: false, unnamed: true };
  }

  // The messages of earlier turns: each user record that has an answer, and the answer. Error records, a user
  // record whose exchange failed, and not-recorded exchanges are not sent.
  function history(records) {
    var kept = records.filter(function (r) { return !r.notRecorded; });
    var out = [];
    for (var i = 0; i < kept.length; i++) {
      if (kept[i].kind === 'user' && kept[i + 1] && kept[i + 1].kind === 'answer') {
        out.push({ role: 'user', content: kept[i].text });
        out.push({ role: 'assistant', content: kept[i + 1].text });
        i++;
      }
    }
    return out;
  }

  // Sends one prompt on a thread and yields what happens:
  //   {type: "record", record}  each record as it is added (the user record first)
  //   {type: "scrubbed" | "piece" | "done", ...}  as streamChat yields them
  //   {type: "thread", thread}  last, in every case: the thread as the view shows it
  // A failed exchange throws after that, with its .code. A declined load or a Stop leaves the user record only.
  async function* run(params, ctx) {
    var p = params || {};
    if (typeof p.prompt !== 'string' || !p.prompt) { throw Object.assign(new Error('parameter "prompt" is required'), { code: 'bad-param', param: 'prompt' }); }
    var rules = ctx.rules || ns.rules;
    var options = {
      model: p.model == null ? null : p.model,
      think: p.think == null ? null : p.think,
      max_tokens: p.max_tokens == null ? 1200 : p.max_tokens,      // UI design, Controls
      timeout: p.timeout == null ? 60 : p.timeout,
      cutoff: p.cutoff || 'error',
    };
    var keep = p.record !== false;
    var born = epoch;               // a lock (forget) after this run began: its not-recorded text is not kept for the page
    var id = typeof p.thread === 'string' && p.thread ? p.thread : newId();
    // The stored text, and the thread name made from it, never hold a secret of the page's environment.
    var storedText = rules.scrub(p.prompt, ctx.environ || {}).text;
    var loaded = await loadThread(id, ctx);
    var thread = loaded.thread;
    var persisted = loaded.persisted;
    var unnamed = !!loaded.unnamed;   // the name comes from the first recorded prompt: an off-record prompt never names a stored thread
    var device = ctx.backend && ctx.backend.id;

    function add(kind, text, model, extra) {
      var r = Object.assign({ kind: kind, text: text, device: device, model: model, time: new Date(ctx.now ? ctx.now() : Date.now()).toISOString(), options: options }, extra || {});
      if (!keep) r.notRecorded = true;
      thread.records.push(r);
      return r;
    }
    function view() { return copy(thread); }
    async function save() {
      if (keep && unnamed) { thread.name = rules.printable(storedText).trim().slice(0, 40) || 'New thread'; unnamed = false; }   // a pasted prompt can carry invisible and bidi characters: a name goes through printable, as a rename does
      if (keep && ctx.threads) {
        var out = copy(thread);
        out.records = out.records.filter(function (r) { return !r.notRecorded; });
        await ctx.threads.put(id, out);
        persisted = true;
      }
      if (born !== epoch) return;
      if (thread.records.some(function (r) { return r.notRecorded; })) LIVE[id] = { thread: thread, persisted: persisted, unnamed: unnamed };
      else delete LIVE[id];
    }

    var messages = history(thread.records).concat([{ role: 'user', content: p.prompt }]);
    var userRecord = add('user', storedText, options.model);
    var saved = false;
    try {   // the view may stop reading at any yield (return()): the user record is saved then too (review N3)
      yield { type: 'record', record: userRecord };

      var ac = new AbortController();
      if (ctx.signal) {
        if (ctx.signal.aborted) ac.abort();
        else ctx.signal.addEventListener('abort', function () { ac.abort(); }, { once: true });
      }
      var active = { ac: ac, model: null };
      if (device) ACTIVE[device] = active;
      var failure = null;
      try {
        var sctx = Object.assign({}, ctx, { signal: ac.signal });
        var sparams = Object.assign({}, options, { onModel: function (m) { active.model = m; }, onProgress: p.onProgress });   // onProgress: the view's load progress
        for await (var ev of ns.tools.streamChat.streamChat(messages, sparams, sctx)) {
          yield ev;
          if (ev.type !== 'done') continue;
          if (ev.cut.withhold) {            // cutoff fail: a cut answer is not shown (source: cut_exit)
            yield { type: 'record', record: add('error', ev.cut.notice, ev.model, { code: 'cut' }) };
          } else {
            yield { type: 'record', record: add('answer', rules.scrub(ev.text, ctx.environ || {}).text, ev.model, { cut: ev.cut.cut, finishReason: ev.finishReason }) };
          }
        }
      } catch (e) {
        failure = e;
      } finally {
        if (device && ACTIVE[device] === active) delete ACTIVE[device];
      }
      if (failure && failure.code !== 'declined' && failure.code !== 'aborted') {
        // The message can hold a device's text (a stream error event): it is cleaned and scrubbed like an answer before it is stored.
        var failText = rules.scrub(rules.answerText(failure.message), ctx.environ || {}).text;
        yield { type: 'record', record: add('error', failText, active.model, { code: failure.code || 'error' }) };
      }
      await save();
      saved = true;
      yield { type: 'thread', thread: view() };
      if (failure) throw failure;
    } finally {
      if (!saved) await save();
    }
  }

  // Stop: abort the request in flight to this backend, then ask the device to interrupt the model.
  // A failed interrupt is not an error to the user (Controls table, Stop).
  async function stop(ctx) {
    var a = ACTIVE[ctx.backend && ctx.backend.id];
    if (!a) return;
    a.ac.abort();
    if (!a.model) return;
    try {
      // not with the caller's signal: the view may have aborted it already
      await ns.backends.device.deviceJson(Object.assign({}, ctx, { signal: undefined }), 'mgmt',
        '/models/' + encodeURIComponent(a.model) + '/interrupt', { method: 'POST' });
    } catch (e) { /* the request is already stopped */ }
  }

  // A lock calls this: the not-recorded exchanges kept for the page are dropped, and a request in flight is aborted.
  function forget() {
    epoch++;
    Object.keys(ACTIVE).forEach(function (k) { try { ACTIVE[k].ac.abort(); } catch (e) { /* already stopped */ } delete ACTIVE[k]; });
    Object.keys(LIVE).forEach(function (k) { delete LIVE[k]; });
  }

  g.chat = { run: run, stop: stop, forget: forget };
})();
