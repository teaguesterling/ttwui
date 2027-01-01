(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  var CUTS = [['error', 'error: show an error and offer to continue'], ['warn', 'warn: keep the answer, with a warning'], ['ok', 'ok: accept the answer'], ['fail', 'fail: stop']];

  // The roles a chat can use, in the order of the layout (OptionsMenus). Not the chatFirst list of the role data.
  var CHAT_ROLES = ['smart', 'fast', 'coder'];

  function isSet(v) { return v !== undefined && v !== null; }

  // The options in effect for the next message: the per-message value wins, then the thread's, then the settings default.
  // The keys are the params of the chat tool. settings: {maxTokens, timeoutSeconds, cutoff} as the store names them.
  function effective(settings, threadOptions, perMessage) {
    var s = settings || {}, t = threadOptions || {}, m = perMessage || {};
    function pick(key, dflt) { return isSet(m[key]) ? m[key] : (isSet(t[key]) ? t[key] : dflt); }
    return {
      model: pick('model', null),
      think: pick('think', null),
      max_tokens: pick('max_tokens', isSet(s.maxTokens) ? s.maxTokens : 1200),
      timeout: pick('timeout', isSet(s.timeoutSeconds) ? s.timeoutSeconds : 60),
      cutoff: pick('cutoff', s.cutoff || 'error'),
      record: pick('record', true),
    };
  }

  // thinking: {supported, toggleable, enabledByDefault} from the model list (Task 17), or null when the device gave none.
  // Think first is off-limits only when the model says it cannot change it.
  function thinkDisabled(thinking) { return !!(thinking && thinking.toggleable === false); }

  // What the switch sends (UI design, Controls; TTt docs/device-api.md 5b). Off sends false. On sends true only when the model
  // does not think by default; a model that already thinks by default is sent nothing.
  function thinkParam(on, thinking) {
    if (!on) return false;
    return thinking && thinking.enabledByDefault === false ? true : null;
  }

  // ctx: {session, thread?, onDone(result)}. result: {params: {model, think, max_tokens, timeout, cutoff, record}, device, keep}.
  // Every text from a device (a model id, a device name) goes in through textContent or an option's text: it is untrusted.
  async function render(host, ctx) {
    var el = ns.ui.shell.el;
    var session = ctx.session, st = session.state;
    var thread = ctx.thread || null;
    ns.ui.shell.clear(host);

    var base = effective({
      maxTokens: await st.settings.get('maxTokens'), timeoutSeconds: await st.settings.get('timeoutSeconds'), cutoff: await st.settings.get('cutoff'),
    }, thread && thread.options, null);

    // Each device's model list (Task 17). A device that does not answer gets one line and no models.
    var devices = await st.backends.list();
    var lists = await Promise.all(devices.map(async function (d) {
      try { return { device: d, models: await ns.tools.models.run({}, await session.ctxFor(d.id)) }; }
      catch (e) { return { device: d, error: true }; }
    }));

    var choices = [{ label: 'Default: the device chooses', model: null, device: null, thinking: null }];
    var groups = [];
    var roleSource = lists.filter(function (l) { return l.models && (session.choice === l.device.id); })[0] || lists.filter(function (l) { return l.models; })[0];
    if (roleSource) {
      var items = {};
      roleSource.models.items.forEach(function (m) { items[m.id] = m; });
      var mine = roleSource.models.roles.filter(function (r) { return CHAT_ROLES.indexOf(r.role) >= 0 && r.model; });
      groups.push({ label: 'Roles for chat', opts: mine.map(function (r) {
        var it = items[r.model];
        return { label: r.role + ': ' + r.model + ', ' + (it && it.running ? 'loaded' : 'not loaded'), model: r.role, device: null, thinking: it ? it.thinking : null };
      }) });
    }
    lists.forEach(function (l) {
      if (!l.models) { groups.push({ label: l.device.name || l.device.id, opts: [{ label: 'Could not be listed', disabled: true }] }); return; }
      groups.push({ label: l.device.name || l.device.id, opts: l.models.items.filter(function (m) { return m.installed; }).map(function (m) {
        return { label: m.id + ', ' + (m.running ? 'loaded' : 'not loaded'), model: m.id, device: l.device.id, thinking: m.thinking };
      }) });
    });

    // The select: the default, then the groups. choices[i] is what option value i means.
    var select = el('select', { class: 'in', id: 'opt-model', 'aria-label': 'Model', css: { flex: '1 1 0', minWidth: '0' } });
    function addOption(parent, o) {
      var opt = globalThis.document.createElement('option');
      opt.value = String(choices.length);
      opt.text = o.label;                                   // text, never markup
      if (o.disabled) opt.disabled = true;
      choices.push(o);
      parent.appendChild(opt);
      return opt;
    }
    var first = globalThis.document.createElement('option');
    first.value = '0'; first.text = choices[0].label;
    select.appendChild(first);
    groups.forEach(function (gr) {
      var og = globalThis.document.createElement('optgroup');
      og.label = gr.label;                                  // an attribute: text only
      gr.opts.forEach(function (o) { addOption(og, o); });
      select.appendChild(og);
    });
    if (base.model !== null) {
      var at = choices.findIndex(function (c, i) { return i > 0 && c.model === base.model && !c.disabled; });
      if (at > 0) select.value = String(at);
    }
    function chosen() { return choices[Number(select.value)] || choices[0]; }

    // Switches
    var think = el('input', { type: 'checkbox', id: 'opt-think', css: { width: '20px', height: '20px', flex: 'none' } });
    var thinkNote = el('span', { class: 'foot', id: 'opt-think-note', css: { display: 'block' } });
    var touched = false;
    function syncThink() {
      var info = chosen().thinking;
      var off = thinkDisabled(info);
      think.disabled = off;
      if (off) {
        think.checked = !!(info && info.enabledByDefault);
        thinkNote.textContent = 'This model does not let you change thinking.';
      } else {
        if (!touched) think.checked = base.think !== null ? base.think : !!(info && info.enabledByDefault);
        thinkNote.textContent = 'Off turns thinking off for this message.';
      }
    }
    think.addEventListener('change', function () { touched = true; });
    select.addEventListener('change', syncThink);
    syncThink();
    var record = el('input', { type: 'checkbox', id: 'opt-record', css: { width: '20px', height: '20px', flex: 'none' } });
    record.checked = base.record !== false;

    // Limits (starts closed)
    var maxTokens = el('input', { class: 'in', id: 'opt-max', type: 'number', min: '1', max: '32768', 'aria-label': 'Longest answer, tokens', value: String(base.max_tokens) });
    var timeout = el('input', { class: 'in', id: 'opt-timeout', type: 'number', min: '1', 'aria-label': 'Timeout, seconds', value: String(base.timeout) });
    var cut = el('select', { class: 'in', id: 'opt-cut', 'aria-label': 'When an answer is cut' }, CUTS.map(function (c) { return el('option', { value: c[0], text: c[1] }); }));
    cut.value = base.cutoff;

    var keep = el('input', { type: 'checkbox', id: 'opt-keep', css: { width: '20px', height: '20px' } });
    keep.checked = !!thread;
    keep.disabled = !thread;
    var error = el('p', { id: 'opt-error', class: 'small bad', role: 'alert' });
    var done = el('button', { class: 'btn p', id: 'opt-done', type: 'button', text: 'Done', css: { flex: '1' } });

    function sec(id, title, open, kids) {
      var d = el('details', { class: 'sec', id: id }, [el('summary', {}, [el('span', { text: title })])].concat(kids));
      if (open) d.open = true;
      return d;
    }
    function row(input, title, note) {
      return el('label', { class: 'row', css: { minHeight: '48px', flexWrap: 'nowrap' } }, [input, el('span', { css: { flexGrow: '1' } }, [title, note])]);
    }
    host.appendChild(el('div', { id: 'options-sheet', css: { display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '560px' } }, [
      el('h1', { text: 'Options', css: { fontSize: '18px' } }),
      el('div', {}, [el('label', { class: 'lbl', for: 'opt-model', text: 'Model' }), el('div', { class: 'row', css: { flexWrap: 'nowrap' } }, [select])]),
      sec('opt-switches', 'Switches', true, [
        row(think, 'Think first', thinkNote),
        row(record, 'Record in the thread', el('span', { class: 'foot', text: 'Off is private: the message and the answer are not stored.', css: { display: 'block' } })),
      ]),
      sec('opt-limits', 'Limits', false, [
        el('div', { class: 'row', css: { flexWrap: 'nowrap', alignItems: 'flex-end' } }, [
          el('div', { css: { flex: '1 1 0', minWidth: '0' } }, [el('label', { class: 'lbl', for: 'opt-max', text: 'Longest answer, tokens' }), maxTokens]),
          el('div', { css: { flex: '1 1 0', minWidth: '0' } }, [el('label', { class: 'lbl', for: 'opt-timeout', text: 'Timeout, seconds' }), timeout]),
        ]),
        el('div', { css: { marginTop: '8px' } }, [el('label', { class: 'lbl', for: 'opt-cut', text: 'When an answer is cut' }), cut]),
      ]),
      el('label', { class: 'row', css: { minHeight: '44px' } }, [keep, ' Keep these for the rest of this thread']),
      error,
      el('div', { class: 'row', css: { flexWrap: 'nowrap' } }, [done]),
    ]));
    ns.ui.shell.setHidden(error, true);

    done.addEventListener('click', async function () {
      var max = Number(maxTokens.value), secs = Number(timeout.value);
      if (!Number.isInteger(max) || max < 1 || max > 32768 || !Number.isInteger(secs) || secs < 1) {
        error.textContent = 'Longest answer is a whole number from 1 to 32768. Timeout is a whole number of seconds, 1 or more.';
        ns.ui.shell.setHidden(error, false);
        return;
      }
      var c = chosen();
      var thinkValue;
      if (think.disabled) thinkValue = null;                                        // the model does not let the page change it
      else if (touched) thinkValue = thinkParam(think.checked, c.thinking);
      else thinkValue = base.think;                                                 // null, or what the thread kept
      var params = { model: c.model, think: thinkValue, max_tokens: max, timeout: secs, cutoff: cut.value, record: record.checked };
      var result = { params: params, device: c.device, keep: keep.checked && !!thread };
      if (result.keep) await st.threads.put(thread.id, Object.assign({}, thread, { options: params }));   // kept on the thread record (Task 19)
      if (ctx.onDone) ctx.onDone(result);
    });
  }

  g.options = { render: render, effective: effective, thinkDisabled: thinkDisabled, thinkParam: thinkParam };
})();
