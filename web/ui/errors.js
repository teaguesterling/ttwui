(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  // Ten messages: the nine of the layout Errors.html, and the locked device of the UI design. Each says what happened,
  // on which device, and one next step. None shows a bare status code or names a mode of the page (UI design, Errors).
  // Every text that comes from a device (a name, a model id) goes in only through textContent.
  //
  //   1 the device cannot be reached         6 the passphrase did not open the keys
  //   2 a route the browser blocks           7 the answer stopped part way
  //   3 the device is busy                   8 a model did not load
  //   4 the answer was cut                   9 the saved keys are gone
  //   5 the key was rejected                10 the device is locked
  //
  // Where the layout has one text and the codes of Tasks 15 to 19 have more than one cause, a message has variants: the
  // text changes, the number and the next step stay.

  function limitOf(d) { return d.limit === undefined || d.limit === null ? 'the limit' : d.limit + ' tokens'; }
  var MESSAGES = {
    1: { tone: 'bad', variants: { _: function (d) {
      return { lead: 'ttwui cannot reach ' + d.device + '.', body: 'It may be off, asleep or on another network.',
        actions: [['retry', 'Try again', true], ['settings', 'Check the address']] };
    } } },
    2: { tone: 'warn', variants: {
      route: function (d) {
        return { lead: 'Disk and device details are not available on this page.',
          body: 'The browser blocks those calls to ' + d.device + '. Chat and tools still work. To see the details, open this page from the address that ttwui-serve gives.',
          actions: [['dismiss', 'Got it']] };
      },
      page: function (d) {
        return { lead: 'The browser blocks this page from calling ' + d.device + '.',
          body: 'This page is secure (https) and the address of the device is not. Open this page over http, or give the device an https address.',
          actions: [['settings', 'Check the address']] };
      },
    } },
    3: { tone: 'warn', variants: { _: function (d) {
      return { lead: 'No device could take this request.', body: d.device + ' is busy. Yours was not sent.', actions: [['retry', 'Try again', true]] };
    } } },
    4: { tone: 'bad', variants: {
      _: function (d) {
        return { lead: 'This answer was cut off at ' + limitOf(d) + '.', body: d.device + ' stopped at the limit. The answer is not complete.',
          actions: [['continue', 'Continue with ' + (d.next || 'more') + ' tokens', true], ['limit', 'Change the limit']] };
      },
      reasoned: function (d) {
        return { lead: (d.model || 'The model') + ' used the whole limit of ' + limitOf(d) + ' to think and wrote no answer.',
          body: 'The answer from ' + d.device + ' is empty. Give it more tokens, or use an Instruct model.',
          actions: [['continue', 'Continue with ' + (d.next || 'more') + ' tokens', true], ['limit', 'Change the limit']] };
      },
    } },
    5: { tone: 'bad', variants: { _: function (d) {
      return { lead: d.device + ' did not accept this key.', body: 'Nothing was saved. Copy the key again from the settings page of the device and paste it here.',
        actions: [['settings', 'Paste a new key', true]] };
    } } },
    6: { tone: 'bad', variants: { _: function () {
      return { lead: 'That passphrase did not open your keys.', body: 'Check Caps Lock and the keyboard language, then try again.',
        actions: [['retry', 'Try again', true], ['erase', 'Erase keys and start again', false, 'd']] };
    } } },
    7: { tone: 'bad', variants: {
      _: function (d) {
        return { lead: 'The connection to ' + d.device + ' dropped during this answer.', body: 'The text above is not complete.', actions: [['retry', 'Ask again', true]] };
      },
      timeout: function (d) {
        return { lead: d.device + ' did not finish this answer in time.', body: 'The text above is not complete. Ask again, or raise the timeout in Options.',
          actions: [['retry', 'Ask again', true], ['limit', 'Change the limit']] };
      },
      empty: function (d) {
        return { lead: d.device + ' sent no answer.', body: 'Ask again, or choose another model in Options.', actions: [['retry', 'Ask again', true]] };
      },
      other: function (d) {
        return { lead: d.device + ' could not answer this request.', body: 'Ask again. If it happens again, check the device.', actions: [['retry', 'Ask again', true]] };
      },
    } },
    8: { tone: 'bad', variants: {
      _: function (d) {
        var kids = [];
        if (d.unloaded) kids.push(['reload', 'Load ' + d.unloaded + ' again']);
        kids.push(['retry', 'Try ' + (d.model || 'the model') + ' again', true]);
        return { lead: d.device + ' could not load ' + (d.model || 'the model') + '.',
          body: d.unloaded ? d.unloaded + ' was unloaded first and is not loaded now.' : 'Nothing was unloaded for it.', actions: kids };
      },
      timeout: function (d) {
        return { lead: d.device + ' did not report ' + (d.model || 'the model') + ' loaded in time.', body: 'It may still be loading. Try again in a minute.',
          actions: [['retry', 'Try again', true]] };
      },
      missing: function (d) {
        return { lead: d.device + ' does not have ' + (d.model || 'that model') + '.', body: 'Choose another model in Options.', actions: [['limit', 'Open Options', true]] };
      },
    } },
    9: { tone: 'warn', variants: { _: function () {
      return { lead: 'This browser no longer has your keys.', body: "The browser's site data was cleared. Your devices are not changed. Paste each key again.",
        actions: [['add-device', 'Add a device', true]] };
    } } },
    10: { tone: 'warn', variants: { _: function (d) {
      return { lead: d.device + ' is locked.', body: 'It does not answer until its key unlocks it. The page can send the saved key to ' + d.device + ' and then ask again.',
        actions: [['unlock', 'Unlock ' + d.device, true]] };
    } } },
  };

  // The route the browser cannot reach from an https page: an http device that is not on this machine. A loopback address
  // is treated as secure by the browser, so it is never blocked.
  function isLoopback(address) {
    var h = String(address || '').replace(/^\[/, '').replace(/\]?(:[0-9]+)?$/, '');
    return h === 'localhost' || h === '::1' || /^127\./.test(h);
  }
  function blockedByPage(e) {
    return !!(e && e.pageSecure && e.deviceScheme === 'http' && !isLoopback(e.deviceAddress));
  }

  // err: {code}. evidence: {device, model, limit, unloaded, route: 'model'|'system'|'account', modelRouteAnswered,
  // pageSecure, deviceScheme, deviceAddress}. Returns {id, variant, device, ...} or null for a code that is not an error
  // (a declined load and a Stop). Every other code gets one of the ten ids, so a view never shows a raw message.
  function classify(err, evidence) {
    var e = evidence || {};
    var code = err && err.code;
    var out = { id: 0, variant: '_', device: e.device || 'the device', model: e.model, limit: e.limit, unloaded: e.unloaded };
    function set(id, variant) { out.id = id; out.variant = variant || '_'; return out; }
    if (code === 'declined' || code === 'aborted') return null;
    switch (code) {
      case 'unreachable':
        if (blockedByPage(e)) return set(2, 'page');
        // A call to a model route that fails is a device that is down. A call to another class of route that fails while a
        // model route answers is a route the browser blocks (layout Errors: "if both fail, show number 1").
        if (e.route && e.route !== 'model' && e.modelRouteAnswered) return set(2, 'route');
        return set(1);
      case 'blocked': return set(2, 'route');
      case 'queue-full': return set(3);
      case 'cut': return set(4);
      case 'reasoned-only': return set(4, 'reasoned');
      case 'key-rejected': return set(5);
      case 'wrong-passphrase': return set(6);
      case 'stream': return set(7);
      case 'timeout': return set(7, 'timeout');
      case 'empty': return set(7, 'empty');
      case 'load-failed': return set(8);
      case 'load-timeout': return set(8, 'timeout');
      case 'not-installed': return set(8, 'missing');
      case 'unknown-backend': case 'origins-missing': case 'keys-gone': case 'not_initialized': return set(9);   // not_initialized: the store the page opened has lost its data (utote)
      case 'device-locked': return set(10);
      default: return set(7, 'other');
    }
  }

  // "Continue with N tokens": four times the limit in effect, at most 32768 (lead default; the layout shows 512 to 2048).
  function continueTokens(limit) { return Math.min(32768, Math.max(1, Number(limit) || 1200) * 4); }

  // The error code that a thread record stands for: an error record has its own code; an answer that was cut is message 4
  // when "When an answer is cut" says error. A whole answer and a user record stand for none.
  function codeOfRecord(rec) {
    if (!rec) return null;
    if (rec.kind === 'error') return rec.code || 'error';
    if (rec.kind === 'answer' && rec.cut && rec.options && rec.options.cutoff === 'error') return 'cut';
    return null;
  }

  function text(id, variant, data) {
    var m = MESSAGES[id];
    var make = m.variants[variant] || m.variants._ || m.variants[Object.keys(m.variants)[0]];
    return make(data || {});
  }
  // One sentence for places that show the message without buttons (the Unlock screen).
  function plain(id, variant, data) { var t = text(id, variant, data); return t.lead + ' ' + t.body; }

  // Draws message `id` into `root`. data: {device, model, limit, next, unloaded, on: {action: fn}}. Only an action
  // with a handler gets a button, except dismiss, settings and add-device, which have one here.
  function render(root, id, data, variant) {
    data = data || {};
    var el = ns.ui.shell.el;
    var t = text(id, variant || data.variant || '_', data);
    var tone = MESSAGES[id].tone;
    var on = Object.assign({
      dismiss: function () { if (note.parentNode) note.parentNode.removeChild(note); },
      settings: function () { globalThis.location.hash = '#settings'; },
      'add-device': function () { globalThis.location.hash = '#add-device'; globalThis.location.reload(); },
    }, data.on || {});
    var kids = [el('p', {}, [el('b', { text: t.lead }), ' ', t.body])];
    var buttons = [];
    t.actions.forEach(function (a) {
      if (!on[a[0]]) return;
      var b = el('button', { class: 'btn' + (a[2] ? ' p' : '') + (a[3] ? ' ' + a[3] : ''), type: 'button', id: 'err-' + a[0], 'data-action': a[0], text: a[1], css: { minHeight: '44px' } });
      b.addEventListener('click', function () { on[a[0]](); });
      buttons.push(b);
    });
    if (buttons.length) kids.push(el('div', { class: 'row' }, buttons));
    var note = el('div', { class: 'note ' + tone, role: 'alert', 'data-error': String(id), 'data-variant': variant || data.variant || '_' }, kids);
    if (root) root.appendChild(note);
    return note;
  }

  // Asks the device whether a model route answers, for message 1 versus message 2. A device that answers with anything
  // (even a locked or rejected answer) is up: the route that failed is then a route the browser blocks.
  async function probe(ctx) {
    try {
      await ns.backends.device.deviceJson(ctx, 'v1', '/models', { timeoutMs: 5000, signal: undefined });
      return true;
    } catch (e) {
      return !(e && (e.code === 'unreachable' || e.code === 'timeout' || e.code === 'aborted'));
    }
  }

  // The evidence for one failed call of the page to the device in `ctx`. `route` is the class of the call that failed.
  async function gather(err, ctx, extra) {
    var ev = Object.assign({ device: ctx.backend && (ctx.backend.name || ctx.backend.id), route: 'model' }, extra || {});
    var b = ctx.backendInfo || {};
    ev.pageSecure = !!(globalThis.location && globalThis.location.protocol === 'https:');
    ev.deviceScheme = b.scheme;
    ev.deviceAddress = b.address;
    if (err && err.code === 'unreachable' && ev.route !== 'model' && !blockedByPage(ev)) ev.modelRouteAnswered = await probe(ctx);
    return ev;
  }

  // The one button that sends a key: "Unlock kitchen" (message 10). It runs the unlock record for the device in `ctx`. The click
  // is the confirmation the control tool asks for. The key is read here, from the store, for ctx.backend only (there is no
  // second id to pass); it reaches the tool through keyOf and goes to the unlock route of ctx.backend and nowhere else.
  // A lock aborts every unlock request that is still waiting (dispose): the request holds the tool context, and the context holds every key.
  var pendingUnlocks = new Set();
  async function unlockDevice(session, ctx) {
    var rec = ns.data.records.unlock;
    var id = ctx.backend.id;
    var ac = new AbortController();
    pendingUnlocks.add(ac);
    var withKey = Object.assign({}, ctx, { confirm: async function () { return true; }, signal: ac.signal,
      keyOf: async function () { return (await session.state.backends.get(id)).key; } });
    try { return await ns.tools.runner.runTool(rec, {}, withKey); }
    finally { pendingUnlocks.delete(ac); }
  }
  function dispose() {
    var list = Array.from(pendingUnlocks);
    pendingUnlocks.clear();
    list.forEach(function (ac) { ac.abort(); });
  }

  // The handlers for the buttons of a message shown for the device `id`. hooks: {retry, continue(tokens), limit, reload(model)}
  // come from the view (it knows the thread). The unlock button sends the key, then asks again; when the unlock call itself
  // fails, the message for that failure replaces this one, so the click never ends in a blank view.
  // ctx is a tool context, or a function that returns one (a promise): the function form keeps no key in the closures of the buttons.
  function handlers(session, ctx, hooks, note) {
    hooks = hooks || {};
    var ctxNow = typeof ctx === 'function' ? ctx : function () { return Promise.resolve(ctx); };
    var on = {};
    ['retry', 'limit', 'reload', 'erase'].forEach(function (k) { if (hooks[k]) on[k] = function () { return hooks[k](); }; });
    if (hooks.continue) on.continue = function () { return hooks.continue(); };
    if (hooks.retry) {
      on.unlock = async function () {
        var c = null;
        try { c = await ctxNow(); await unlockDevice(session, c); }
        catch (e) {
          var host = note() && note().parentNode;
          if (note() && note().parentNode) note().parentNode.removeChild(note());
          if (host) await show(host, e, c || {}, { route: 'account' });
          return;
        }
        if (note() && note().parentNode) note().parentNode.removeChild(note());
        return hooks.retry();
      };
    }
    return on;
  }

  // classify + render in one call, for the views.
  async function show(root, err, ctx, extra) {
    var ev = await gather(err, ctx, extra);
    var c = classify(err, ev);
    if (!c) return null;
    var data = Object.assign({}, ev, extra || {}, c);
    return render(root, c.id, data, c.variant);
  }

  g.errors = { classify: classify, render: render, text: text, continueTokens: continueTokens, codeOfRecord: codeOfRecord, plain: plain, gather: gather, show: show, unlockDevice: unlockDevice, dispose: dispose, handlers: handlers, MESSAGES: MESSAGES };
})();
