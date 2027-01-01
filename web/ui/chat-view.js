(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  // The chat thread (layouts Main.html and ThreadPhone.html): the thread list in a side panel, the records of the open
  // thread, the composer, the summary line. The view calls chat.run (Task 19) and the messages of Task 24.
  //
  // Everything that came from a model or a device (answers, names, model ids) goes in through textContent or a text node,
  // never as markup. The answer text has been through the answer-text rule in streamChat already.
  // One request at a time: while one runs the Send button is the Stop button and a second send does nothing.

  function fmtTime(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function fallbackCopy(text) {
    var doc = globalThis.document;
    var ta = doc.createElement('textarea');
    ta.value = text;
    Object.assign(ta.style, { position: 'fixed', left: '-9999px' });
    doc.body.appendChild(ta);
    ta.select();
    try { doc.execCommand('copy'); } catch (e) { /* no clipboard */ }
    doc.body.removeChild(ta);
  }
  // Copy sends nothing to any device.
  function copyText(text) {
    var nav = globalThis.navigator;
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      return nav.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
    }
    fallbackCopy(text);
    return Promise.resolve();
  }

  // host: the element the view draws into. ctx: {session}. The nodes are made before the first await, so #thread is there
  // at once; the stored threads fill it in afterwards.
  var disposers = [];

  async function render(host, ctx) {
    var el = ns.ui.shell.el;
    var hide = ns.ui.shell.setHidden;
    var session = ctx.session, st = session.state, E = ns.ui.errors;

    var cur = { id: null, thread: null };     // the open thread; id is null until the first exchange is stored
    var live = null;                            // {ac, ctx, device} while a request runs
    var pending = null;                         // {params, device}: the Options sheet's result, for the next message only
    var records = [];                           // the records on the screen
    var screen = {};                            // id -> thread as last shown, so a not-recorded exchange stays until reload
    var names = {};                             // backend id -> name
    var partial = null;                         // {node, text} the answer as it streams

    // ---- nodes
    var title = el('h1', { id: 'thread-title', text: 'New thread', css: { fontSize: '20px', minWidth: '0' } });
    var renameBtn = el('button', { class: 'btn', id: 'thread-rename', type: 'button', text: 'Rename', 'aria-label': 'Rename this thread', css: { minHeight: '44px' } });
    var removeBtn = el('button', { class: 'btn', id: 'thread-remove', type: 'button', text: 'Delete', 'aria-label': 'Delete this thread', css: { minHeight: '44px' } });
    var renameInput = el('input', { class: 'in', id: 'thread-rename-input', type: 'text', 'aria-label': 'Thread name', maxlength: '80' });
    var renameSave = el('button', { class: 'btn p', id: 'thread-rename-save', type: 'button', text: 'Save name', css: { minHeight: '44px' } });
    var renameBox = el('div', { class: 'row', id: 'thread-rename-box', css: { flexWrap: 'nowrap' } }, [renameInput, renameSave]);
    var removeYes = el('button', { class: 'btn d', id: 'thread-remove-yes', type: 'button', text: 'Yes, delete it', css: { minHeight: '44px' } });
    var removeNo = el('button', { class: 'btn', id: 'thread-remove-no', type: 'button', text: 'No, keep it', css: { minHeight: '44px' } });
    var removeBox = el('div', { class: 'note warn', id: 'thread-remove-confirm', role: 'alertdialog' }, [
      el('p', { text: 'Delete this thread? Its messages are removed from this browser.' }), el('div', { class: 'row' }, [removeYes, removeNo]),
    ]);
    var thread = el('div', { id: 'thread', class: 'mute', 'aria-live': 'polite', css: { display: 'flex', flexDirection: 'column', gap: '10px' } }, [
      el('p', { text: 'No messages yet.' }),
    ]);
    var confirmHost = el('div', { id: 'confirm-host' });
    var optionsHost = el('div', { id: 'options-host' });
    var input = el('input', { class: 'in', id: 'chat-input', type: 'text', placeholder: 'Ask a question', autocomplete: 'off', 'aria-label': 'Message', css: { flexGrow: '1', minWidth: '0' } });
    var optBtn = el('button', { class: 'btn', id: 'chat-options', type: 'button', text: 'Options', 'aria-label': 'Options', title: 'Options', css: { minHeight: '44px' } });
    var sendBtn = el('button', { class: 'btn p', id: 'chat-send', type: 'button', text: 'Send', 'aria-label': 'Send', title: 'Send', css: { minHeight: '44px' } });
    var summary = el('p', { id: 'summary', class: 'foot', role: 'status' });
    var listHost = el('div', { id: 'thread-list', css: { display: 'flex', flexDirection: 'column', gap: '4px' } });
    var newBtn = el('button', { class: 'btn', id: 'thread-new', type: 'button', text: 'New thread', css: { marginTop: '6px', minHeight: '44px' } });
    var hideSide = el('button', { class: 'btn q', id: 'side-hide', type: 'button', text: 'Hide', 'aria-label': 'Hide threads', title: 'Hide threads', css: { minHeight: '44px' } });
    var showSide = el('button', { class: 'btn q', id: 'side-show', type: 'button', text: 'Show', 'aria-label': 'Show threads', title: 'Show threads', css: { minHeight: '44px' } });
    var app = el('div', { class: 'app', id: 'chat', 'data-side': 'auto', css: { display: 'flex', flexWrap: 'wrap', flexGrow: '1' } }, [
      el('div', { class: 'side', id: 'thread-side' }, [
        el('div', { class: 'row', css: { justifyContent: 'space-between' } }, [el('h2', { class: 'h', text: 'Threads' }), hideSide]), listHost, newBtn,
      ]),
      el('div', { class: 'sidec' }, [showSide, el('span', { class: 'sidec-l h', text: 'Threads' })]),
      el('div', { css: { flex: '999 1 560px', minWidth: '0', padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: '12px' } }, [
        el('div', { class: 'row' }, [title, el('span', { css: { flexGrow: '1' } }), renameBtn, removeBtn]),
        renameBox, removeBox, thread, confirmHost, optionsHost,
        el('div', { class: 'row', css: { flexWrap: 'nowrap' } }, [optBtn, el('label', { for: 'chat-input', text: 'Message', css: { position: 'absolute', left: '-9999px' } }), input, sendBtn]),
        summary,
      ]),
    ]);
    host.appendChild(app);
    hide(renameBox, true);
    hide(removeBox, true);

    var sheet = ns.ui.confirmLoad.make(confirmHost, { onCancel: function () { if (live) { ns.tools.chat.stop(live.ctx); live.ac.abort(); } } });

    // ---- helpers
    function nameOf(id) { return names[id] || id; }
    async function loadNames() { (await st.backends.list()).forEach(function (d) { names[d.id] = d.name || d.id; }); }

    async function evidenceFor(rec) {
      var b = rec.device ? await st.backends.get(rec.device).catch(function () { return null; }) : null;
      var limit = rec.options && rec.options.max_tokens;
      return {
        device: nameOf(rec.device), model: rec.model, limit: limit, next: E.continueTokens(limit), unloaded: sheet.unloaded(),
        route: 'model', pageSecure: !!(globalThis.location && globalThis.location.protocol === 'https:'),
        deviceScheme: b && b.scheme, deviceAddress: b && b.address,
      };
    }

    // The message for an error record, or for a cut answer, drawn into `into`. The buttons ask again, continue with more
    // tokens, open Options, or unlock the device and ask again.
    async function drawMessage(code, rec, into) {
      var ev = await evidenceFor(rec);
      var c = E.classify({ code: code }, ev);
      if (!c) return;
      var note = null;
      var known = true;
      try { await session.ctxFor(rec.device); } catch (e) { known = false; /* the device is gone from the store: no unlock */ }
      // The context is made again when a button needs it: the buttons hold no context, and a context holds every device key.
      var on = known ? E.handlers(session, function () { return session.ctxFor(rec.device); }, {
        retry: function () { return rerun({}, rec.device); },
        continue: function () { return rerun({ max_tokens: ev.next }, rec.device); },
        limit: function () { return openOptions(); },
      }, function () { return note; }) : {};
      note = E.render(into, c.id, Object.assign({}, ev, c, { on: on }), c.variant);
    }

    function drawUser(rec) {
      var n = el('div', { class: 'rec msg u', 'data-kind': 'user' }, [el('span', { class: 'rec-text', text: rec.text, css: { whiteSpace: 'pre-wrap' } })]);
      if (rec.notRecorded) n.appendChild(el('span', { class: 'foot not-recorded', text: 'not recorded', css: { display: 'block' } }));
      return n;
    }

    function drawAnswer(rec) {
      var copy = el('button', { class: 'btn q copy', type: 'button', text: 'Copy', 'aria-label': 'Copy the answer', title: 'Copy the answer', css: { minHeight: '44px' } });
      var again = el('button', { class: 'btn q rerun', type: 'button', text: 'Run again', 'aria-label': 'Run again', title: 'Run again', css: { minHeight: '44px' } });
      copy.addEventListener('click', function () { copyText(rec.text); });
      again.addEventListener('click', function () { rerun({}, rec.device); });
      var foot = el('div', { class: 'row foot', css: { gap: '8px' } }, [
        el('span', { class: 'rec-foot', text: nameOf(rec.device) + ' · ' + (rec.model || '') + ' · ' + fmtTime(rec.time) + (rec.notRecorded ? ' · not recorded' : '') }),
        copy, again,
      ]);
      var wrap = el('div', { class: 'rec', 'data-kind': 'answer', css: { alignSelf: 'flex-start', maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: '6px' } }, [
        el('div', { class: 'msg' }, [el('span', { class: 'rec-text', text: rec.text, css: { whiteSpace: 'pre-wrap' } })]), foot,
      ]);
      var code = E.codeOfRecord(rec);
      if (code) drawMessage(code, rec, wrap);
      else if (rec.cut) wrap.appendChild(el('p', { class: 'foot cut-warning', text: E.plain(4, '_', { device: nameOf(rec.device), limit: rec.options && rec.options.max_tokens }) }));
      return wrap;
    }

    function drawError(rec) {
      var wrap = el('div', { class: 'rec', 'data-kind': 'error' });
      drawMessage(rec.code || 'error', rec, wrap);
      return wrap;
    }

    function draw(rec) {
      return rec.kind === 'user' ? drawUser(rec) : (rec.kind === 'answer' ? drawAnswer(rec) : drawError(rec));
    }

    function showRecords(list) {
      ns.ui.shell.clear(thread);
      partial = null;
      if (!list.length) thread.appendChild(el('p', { text: 'No messages yet.' }));
      list.forEach(function (r) { thread.appendChild(draw(r)); });
    }

    function setTitle(name) { title.textContent = name || 'New thread'; }

    async function refreshList() {
      await ns.ui.threadList.render(listHost, { session: session, currentId: cur.id, onOpen: function (id) { openThread(id); } });
    }

    async function openThread(id) {
      if (live) return;
      var stored = await st.threads.get(id);
      var shown = screen[id];
      var t = shown && shown.records.some(function (r) { return r.notRecorded; }) ? shown : stored;
      if (!t) return;
      cur.id = id;
      cur.thread = Object.assign({}, stored || t, { id: id });
      records = t.records || [];
      setTitle(t.name);
      showRecords(records);
      await refreshList();
      updateSummary();
    }

    function newThread() {
      if (live) return;
      cur.id = null; cur.thread = null; records = [];
      setTitle('New thread');
      showRecords(records);
      refreshList();
      updateSummary();
    }

    async function settingsNow() {
      return { maxTokens: await st.settings.get('maxTokens'), timeoutSeconds: await st.settings.get('timeoutSeconds'), cutoff: await st.settings.get('cutoff') };
    }

    async function updateSummary() {
      try {
        var eff = ns.ui.options.effective(await settingsNow(), cur.thread && cur.thread.options, pending && pending.params);
        await loadNames();
        var dev = pending && pending.device ? nameOf(pending.device) : (session.choice && session.choice !== 'best' ? nameOf(session.choice) : 'Best available');
        summary.textContent = 'Model: ' + (eff.model || 'chosen by the device') + ' · Device: ' + dev + ' · ' + (eff.record ? 'Recorded in the thread' : 'Not recorded');
      } catch (e) { /* the store is locked: the view is leaving */ }
    }

    g.chatView.refresh = function () { return updateSummary(); };   // the Devices menu calls this when it closes
    // A lock calls this (app.js). It stops a request in flight and drops what the view holds: the thread as shown, the typed
    // text, the answer as it streams, and the tool context of the request. The screen is removed by the Unlock view.
    // The page draws a new chat view each time the person comes back to the chat. Each one adds its disposer to a list, and a
    // lock runs them all in a loop (a chain of calls would be as deep as the number of views drawn).
    disposers.push(function () {
      dead = true;
      sheet.dismiss();
      if (live) { var l = live; live = null; try { ns.tools.chat.stop(l.ctx || {}); } catch (e) { /* stopping is best effort */ } l.ac.abort(); }
      records = []; screen = {}; names = {}; partial = null; pending = null;
      cur.id = null; cur.thread = null;
      input.value = ''; renameInput.value = '';
      thread.textContent = '';
      delete g.chatView.refresh;
    });

    function setRunning(on) {
      sendBtn.id = on ? 'chat-stop' : 'chat-send';
      sendBtn.textContent = on ? 'Stop' : 'Send';
      sendBtn.setAttribute('aria-label', on ? 'Stop' : 'Send');
      sendBtn.title = on ? 'Stop' : 'Send';
      sendBtn.className = on ? 'btn d' : 'btn p';
    }

    var dead = false;   // set by a lock: a run that ends later writes nothing back into the view

    function addPiece(text) {
      if (!partial) {
        var t = globalThis.document.createTextNode('');
        var n = el('div', { class: 'msg partial', id: 'partial-answer', css: { whiteSpace: 'pre-wrap' } }, [t]);
        if (thread.firstChild && thread.firstChild.tagName === 'P' && !thread.querySelector('.rec')) ns.ui.shell.clear(thread);
        thread.appendChild(n);
        partial = { node: n, text: t };
      }
      partial.text.appendData(text);
    }

    // ---- send
    async function send(text, over) {
      if (live || !text) return;
      over = over || {};
      var ac = new AbortController();
      live = { ac: ac, ctx: null, device: null };
      setRunning(true);
      var shownAny = false;
      try {
        await loadNames();
        var eff = ns.ui.options.effective(await settingsNow(), cur.thread && cur.thread.options, Object.assign({}, pending && pending.params, over.params));
        var chosen = over.device || (pending && pending.device);   // Run again, Continue and the retry after Unlock name the device of the message
        pending = null;
        var dev = chosen || await ns.ui.devicesMenu.target(session, eff.model);
        if (!dev) {
          // Best available found no device that is reachable and unlocked. The request still goes to one saved device, a locked
          // one first, so the person sees that device's own message (message 10 has the unlock button) and not a blank view.
          var all = await ns.ui.devicesMenu.states(session);
          var pick = all.filter(function (d) { return d.locked; })[0] || all[0];
          if (!pick) { E.render(thread, 9, { on: {} }); return; }
          dev = pick.id;
        }
        live.device = dev;
        var dctx = await session.ctxFor(dev);
        var rctx = Object.assign({}, dctx, { confirm: sheet.confirm, signal: ac.signal });
        live.ctx = rctx;
        var params = { prompt: text, thread: cur.id || undefined, model: eff.model, think: eff.think, max_tokens: eff.max_tokens,
          timeout: eff.timeout, cutoff: eff.cutoff, record: eff.record, onProgress: sheet.progress };
        if (thread.querySelector('p') && !thread.querySelector('.rec')) ns.ui.shell.clear(thread);
        for await (var ev of ns.tools.chat.run(params, rctx)) {
          if (dead) break;
          if (ev.type === 'record') {
            var r = ev.record;
            if (r.kind === 'answer') { if (partial) { partial.node.remove(); partial = null; } }
            if (r.kind === 'error' && partial) { partial.node.removeAttribute('id'); partial = null; }   // the text so far stays; message 7 says it is not complete
            thread.appendChild(draw(r));
            shownAny = true;
            sheet.finish();
          } else if (ev.type === 'piece') {
            sheet.finish();
            addPiece(ev.text);
          } else if (ev.type === 'scrubbed') {
            thread.appendChild(el('p', { class: 'foot scrubbed', text: 'A secret was removed from your message before it was sent.' }));
          } else if (ev.type === 'thread') {
            cur.id = ev.thread.id;
            cur.thread = Object.assign({}, ev.thread);
            records = ev.thread.records;
            screen[cur.id] = ev.thread;
            setTitle(ev.thread.name);
          }
        }
      } catch (e) {
        if (e && e.code === 'aborted' && partial) {
          partial.node.removeAttribute('id');
          thread.appendChild(el('p', { class: 'foot stopped', text: 'Stopped.' }));
          partial = null;
        } else if (!shownAny && e && e.code !== 'declined' && e.code !== 'aborted') {
          // nothing was recorded for this exchange (the device was not found, the store failed): show the message for it
          var wrap = el('div', { class: 'rec', 'data-kind': 'error' });
          thread.appendChild(wrap);
          var c = E.classify(e, { device: live && live.device ? nameOf(live.device) : 'the device', route: 'model' });
          if (c) E.render(wrap, c.id, Object.assign({}, c, { on: {} }), c.variant);
        }
      } finally {
        sheet.finish();
        if (dead) return;
        live = null;
        setRunning(false);
        await refreshList();
        await updateSummary();
      }
    }

    // Run again: the last user text, with the options of that exchange. `over` changes some (Continue raises the limit).
    function rerun(over, device) {
      var lastUser = null;
      for (var i = records.length - 1; i >= 0 && !lastUser; i--) if (records[i].kind === 'user') lastUser = records[i];
      if (!lastUser) return;
      var o = Object.assign({}, lastUser.options || {}, over || {});
      return send(lastUser.text, { device: device, params: { model: o.model, think: o.think, max_tokens: o.max_tokens, timeout: o.timeout, cutoff: o.cutoff } });
    }

    function openOptions() {
      ns.ui.shell.clear(optionsHost);
      var inner = el('div', {});
      optionsHost.appendChild(inner);
      var cancel = el('button', { class: 'btn', id: 'options-cancel', type: 'button', text: 'Close', css: { minHeight: '44px' } });
      cancel.addEventListener('click', function () { ns.ui.shell.clear(optionsHost); });
      var t = cur.id ? Object.assign({}, cur.thread, { id: cur.id }) : null;
      return ns.ui.options.render(inner, { session: session, thread: t, onDone: async function (result) {
        pending = { params: result.params, device: result.device };
        if (cur.id) { var s2 = await st.threads.get(cur.id); if (s2) cur.thread = Object.assign({}, s2, { id: cur.id }); }
        ns.ui.shell.clear(optionsHost);
        updateSummary();
      } }).then(function () { optionsHost.appendChild(cancel); });
    }

    // ---- events
    sendBtn.addEventListener('click', function () {
      if (live) { var l = live; ns.tools.chat.stop(l.ctx || {}); l.ac.abort(); return; }
      var text = input.value.trim();
      if (!text) return;
      input.value = '';
      send(text);
    });
    input.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && !live) { ev.preventDefault(); sendBtn.click(); } });
    optBtn.addEventListener('click', function () { openOptions(); });
    newBtn.addEventListener('click', newThread);
    hideSide.addEventListener('click', function () { app.setAttribute('data-side', 'closed'); });
    showSide.addEventListener('click', function () { app.setAttribute('data-side', 'open'); });
    renameBtn.addEventListener('click', function () {
      if (!cur.id) return;
      renameInput.value = title.textContent;
      hide(renameBox, false);
      renameInput.focus();
    });
    renameSave.addEventListener('click', async function () {
      if (cur.id && await ns.ui.threadList.rename(session, cur.id, renameInput.value)) {
        var s3 = await st.threads.get(cur.id);
        cur.thread = Object.assign({}, s3, { id: cur.id });
        setTitle(s3.name);
        await refreshList();
      }
      hide(renameBox, true);
    });
    removeBtn.addEventListener('click', function () { if (cur.id) hide(removeBox, false); });
    removeNo.addEventListener('click', function () { hide(removeBox, true); });
    removeYes.addEventListener('click', async function () {
      var id = cur.id;
      hide(removeBox, true);
      if (!id) return;
      await ns.ui.threadList.remove(session, id);
      delete screen[id];
      newThread();
    });

    // ---- start: the most recent stored thread opens, so a reload shows the conversation again
    await loadNames();
    var all = await ns.ui.threadList.list(session);
    if (all.length) await openThread(all[0].id); else await refreshList();
    await updateSummary();
    return { send: send, rerun: rerun, refresh: updateSummary };
  }

  g.chatView = { render: render, dispose: function () {
    var list = disposers.splice(0, disposers.length), failed = null;
    list.forEach(function (d) { try { d(); } catch (e) { failed = failed || e; } });   // one that throws does not stop the others
    if (failed) throw failed;
  } };
})();
