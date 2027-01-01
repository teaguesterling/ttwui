(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  var THEME_NAMES = [['deepfield', 'Deep Field'], ['duck', 'Duck'], ['solarized', 'Solarized'], ['sepia', 'Sepia'], ['github', 'GitHub'], ['mono', 'Mono'], ['contrast', 'High contrast']];
  var MODES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];
  var LOCK_MINUTES = [5, 15, 30, 60];
  var disposers = [];   // one for each Change form that was opened: a lock runs them (abort the request, clear the typed key)

  // The words for a refused passphrase change. A message never holds a typed passphrase.
  function changeText(e) {
    if (e && e.code === 'wrong-passphrase') return 'The current passphrase is wrong. Nothing was changed.';
    if (e && e.code === 'locked') return 'The keys are locked. Unlock them first.';
    if (e && typeof e.code === 'string' && /^(short-|common-)/.test(e.code)) return e.message;
    return 'The passphrase could not be changed. Nothing was changed.';
  }

  // ctx: {session, root, rearm(), lockNow(), retighten()}. Everything the page shows comes from the store.
  // A device's key is never shown, not even in part: a row says "Key set".
  async function render(main, ctx) {
    var el = ns.ui.shell.el;
    var hide = ns.ui.shell.setHidden;
    var st = ctx.session.state;
    ns.ui.shell.clear(main);

    var theme = await st.settings.get('theme');
    var mode = await st.settings.get('mode');
    var ask = await st.settings.get('askBeforeModelChange');
    var lock = await st.settings.get('lockMinutes');

    function applyLook() {
      return Promise.all([st.settings.get('theme'), st.settings.get('mode')]).then(function (v) {
        ns.ui.theme.apply(ctx.root, globalThis.location.search, { theme: v[0], mode: v[1] });
      });
    }

    // Look
    var themeSel = el('select', { class: 'in', id: 'set-theme', 'aria-label': 'Theme' }, THEME_NAMES.map(function (t) {
      var o = el('option', { value: t[0], text: t[1] });
      if (t[0] === theme) o.selected = true;
      return o;
    }));
    themeSel.addEventListener('change', async function () { await st.settings.set('theme', themeSel.value); await applyLook(); });
    var modeButtons = MODES.map(function (m) {
      var b = el('button', { class: 'btn' + (m[0] === mode ? ' p' : ''), id: 'set-look-' + m[0], type: 'button', 'aria-pressed': m[0] === mode ? 'true' : 'false', text: m[1], css: { flex: '1' } });
      b.addEventListener('click', async function () {
        await st.settings.set('mode', m[0]);
        modeButtons.forEach(function (x, i) { var on = MODES[i][0] === m[0]; x.className = 'btn' + (on ? ' p' : ''); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        await applyLook();
      });
      return b;
    });

    // Ask before a model change
    function radio(id, name, value, label, checked, onChange) {
      var input = el('input', { type: 'radio', name: name, id: id, value: value, css: { width: '20px', height: '20px', flex: 'none' } });
      input.checked = checked;
      input.addEventListener('change', function () { if (input.checked) onChange(value); });
      return el('label', { class: 'row', css: { minHeight: '44px', flexWrap: 'nowrap' } }, [input, ' ' + label]);
    }
    var askBox = el('fieldset', { css: { border: '0', padding: '0', margin: '0' } }, [
      el('legend', { class: 'h', text: 'Ask before a model change', css: { padding: '0', marginBottom: '2px' } }),
      radio('set-ask-unload', 'ask', 'unload', 'Only when another model gets unloaded', ask === 'unload', function (v) { st.settings.set('askBeforeModelChange', v); }),
      radio('set-ask-always', 'ask', 'always', 'Every time a model loads', ask === 'always', function (v) { st.settings.set('askBeforeModelChange', v); }),
    ]);

    // Keys
    var lockSel = el('select', { class: 'in', id: 'set-lock', 'aria-label': 'Lock keys after' }, LOCK_MINUTES.concat(LOCK_MINUTES.indexOf(Number(lock)) < 0 ? [Number(lock)] : []).map(function (m) {
      var o = el('option', { value: String(m), text: m + ' minutes without use' });
      if (m === Number(lock)) o.selected = true;
      return o;
    }));
    lockSel.addEventListener('change', async function () { await st.settings.set('lockMinutes', Number(lockSel.value)); if (ctx.rearm) ctx.rearm(); });
    var lockNow = el('button', { class: 'btn', id: 'set-lock-now', type: 'button', text: 'Lock now', css: { flex: '1' } });
    lockNow.addEventListener('click', function () { ctx.lockNow(); });
    var passOpen = el('button', { class: 'btn', id: 'set-pass-open', type: 'button', text: 'Change passphrase', css: { flex: '1' } });

    var cpOld = el('input', { class: 'in', id: 'cp-old', type: 'password', autocomplete: 'off', 'aria-label': 'Current passphrase' });
    var cpNew = el('input', { class: 'in', id: 'cp-new', type: 'password', autocomplete: 'off', 'aria-label': 'New passphrase' });
    var cpConfirm = el('input', { class: 'in', id: 'cp-confirm', type: 'password', autocomplete: 'off', 'aria-label': 'New passphrase again' });
    var cpGo = el('button', { class: 'btn p', id: 'cp-go', type: 'button', text: 'Change passphrase' });
    var cpResult = el('div', { id: 'cp-result', role: 'status', 'aria-live': 'polite', class: 'small' });
    var cpForm = el('div', { id: 'cp-form', class: 'note', css: { flexDirection: 'column', gap: '8px' } }, [
      el('label', { class: 'lbl', for: 'cp-old', text: 'Current passphrase' }), cpOld,
      el('label', { class: 'lbl', for: 'cp-new', text: 'New passphrase' }), cpNew,
      el('label', { class: 'lbl', for: 'cp-confirm', text: 'New passphrase again' }), cpConfirm,
      el('p', { id: 'cp-note', class: 'small mute', text: ns.ui.firstRun.NEW_PASSPHRASE_NOTE }),
      cpGo, cpResult,
    ]);
    hide(cpForm, true);
    passOpen.addEventListener('click', function () { hide(cpForm, !cpForm.hidden); });
    cpGo.addEventListener('click', async function () {
      var a = cpOld.value, b = cpNew.value, c = cpConfirm.value;
      cpOld.value = ''; cpNew.value = ''; cpConfirm.value = '';              // no typed passphrase stays in a field
      var text, bad = false;
      try {
        if (b !== c) { text = 'The two new passphrases are not the same. Nothing was changed.'; bad = true; }
        else { await st.changePassphrase(a, b); text = 'The passphrase is changed. Use the new one the next time you unlock.'; }
      } catch (e) { text = changeText(e); bad = true; }
      a = b = c = '';
      cpResult.textContent = text;
      cpResult.className = 'small' + (bad ? ' bad' : '');
    });

    // Devices
    var devBox = el('div', { id: 'set-devices', css: { display: 'flex', flexDirection: 'column', gap: '8px' } });
    var addBtn = el('button', { class: 'btn', id: 'set-add-device', type: 'button', text: 'Add a device' });
    addBtn.addEventListener('click', function () { globalThis.location.hash = '#add-device'; globalThis.location.reload(); });   // an open load: see csp.js

    async function drawDevices() {
      ns.ui.shell.clear(devBox);
      var list = await st.backends.list();
      if (!list.length) devBox.appendChild(el('p', { id: 'set-no-devices', class: 'mute', text: 'No device is saved. Add one to chat.' }));
      list.forEach(function (saved) {
        var b = Object.assign({}, saved); delete b.key;   // the buttons below keep b for as long as the page holds this view: no key in it (a Change reads the saved key when it needs it)
        var row = el('div', { class: 'row', 'data-device': b.id, css: { flexWrap: 'wrap', gap: '8px', alignItems: 'center' } });
        row.appendChild(el('span', { css: { flexGrow: '1' } }, [el('b', { text: b.name || b.id }), el('span', { class: 'foot', text: ' ' + b.scheme + '://' + b.address + ' · Key set', css: { display: 'block' } })]));
        var change = el('button', { class: 'btn dev-change', type: 'button', text: 'Change' });
        var remove = el('button', { class: 'btn d dev-remove', type: 'button', text: 'Remove' });
        change.addEventListener('click', function () { drawChange(row, b); });
        remove.addEventListener('click', function () { drawRemove(row, b); });
        row.appendChild(change); row.appendChild(remove);
        devBox.appendChild(row);
      });
    }

    function drawRemove(row, b) {
      var old = row.querySelector('.dev-confirm'); if (old) old.remove();
      var yes = el('button', { class: 'btn d', id: 'dev-remove-yes', type: 'button', text: 'Yes, remove it' });
      var no = el('button', { class: 'btn', id: 'dev-remove-no', type: 'button', text: 'No, keep it' });
      var box = el('div', { class: 'note bad dev-confirm', id: 'dev-remove-confirm', role: 'alertdialog', css: { flexBasis: '100%' } }, [
        el('p', { text: 'Remove ' + (b.name || b.id) + '? This removes the saved device and its key from this browser. Your threads and settings stay.' }),
        el('div', { css: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, [yes, no]),
      ]);
      row.appendChild(box);
      no.addEventListener('click', function () { box.remove(); });
      yes.addEventListener('click', async function () {
        var failed = false;
        try { await st.backends.remove(b.id); }
        catch (e) { failed = true; }
        finally { await ctx.retighten(); }          // always: tighten again from meta/origins, whatever the store write did
        await drawDevices();
        if (failed) devBox.appendChild(el('p', { id: 'dev-remove-error', class: 'small bad', text: 'The device could not be removed completely. Check the list.' }));
      });
    }

    function drawChange(row, b) {
      var old = row.querySelector('.dev-form'); if (old) old.remove();
      var addr = el('input', { class: 'in', id: 'dc-address', type: 'text', autocomplete: 'off', 'aria-label': 'Device address', value: b.scheme + '://' + b.address });
      var key = el('input', { class: 'in', id: 'dc-key', type: 'password', autocomplete: 'off', 'aria-label': 'New device key', placeholder: 'Key set. Paste a new key to replace it.' });
      var test = el('button', { class: 'btn', id: 'dc-test', type: 'button', text: 'Test connection' });
      var save = el('button', { class: 'btn p', id: 'dc-save', type: 'button', text: 'Save' });
      var cancel = el('button', { class: 'btn q', id: 'dc-cancel', type: 'button', text: 'Cancel' });
      var ac = new AbortController();     // a lock aborts a test or a save that is waiting, and drops the typed key
      disposers.push(function () { ac.abort(); key.value = ''; });
      var result = el('div', { id: 'dc-result', role: 'status', 'aria-live': 'polite', class: 'small' });
      var form = el('div', { class: 'note dev-form', css: { flexBasis: '100%', flexDirection: 'column', gap: '8px' } }, [
        el('label', { class: 'lbl', for: 'dc-address', text: 'Device address' }), addr,
        el('label', { class: 'lbl', for: 'dc-key', text: 'Device key' }), key,
        el('p', { id: 'dc-note', class: 'small mute', text: 'A new address needs Remove, then Add a device. A key can change here.' }),
        el('div', { class: 'row' }, [test, save, cancel]), result,
      ]);
      row.appendChild(form);
      function say(t, bad) { result.textContent = t; result.className = 'small' + (bad ? ' bad' : ''); }
      // The key to test with: the typed one, else the saved one (read here, never put in a field).
      async function read() {
        var a = ns.ui.firstRun.parseAddress(addr.value);
        var k = key.value.trim() === '' ? (await st.backends.get(b.id)).key : ns.backends.address.checkKey(key.value);
        return { scheme: a.scheme, address: a.address, key: k };
      }
      // A saved device keeps its address: its key goes only to the origin it was saved with (the store refuses too).
      async function reachable(d) {
        if (d.scheme + '://' + d.address !== b.scheme + '://' + b.address) {
          say('A saved device keeps its address. Remove the device and add it again to use another address.', true);
          return false;
        }
        return true;
      }
      cancel.addEventListener('click', function () { form.remove(); });
      test.addEventListener('click', async function () {
        try {
          var d = await read();
          if (!(await reachable(d))) return;
          say('Testing the connection…');
          await ns.ui.firstRun.testConnection(d.scheme, d.address, d.key, ac.signal);
          say('Connected. The device answered and accepted the key.');
        } catch (e) { say(ns.ui.firstRun.resultText(e), true); }
      });
      save.addEventListener('click', async function () {
        try {
          var d = await read();
          if (!(await reachable(d))) return;
          say('Testing the connection…');
          await ns.ui.firstRun.testConnection(d.scheme, d.address, d.key, ac.signal);
          await st.backends.change({ id: b.id, name: b.name, kind: 'device', scheme: d.scheme, address: d.address, key: d.key });
          key.value = ''; d = null;
          await ctx.retighten();
          await drawDevices();
        } catch (e) { say(ns.ui.firstRun.resultText(e), true); }
      });
    }

    function section(title, kids) { return el('div', {}, [el('h2', { class: 'h', text: title, css: { marginBottom: '6px' } })].concat(kids)); }
    main.appendChild(el('div', { id: 'settings', css: { display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '560px' } }, [
      el('h1', { text: 'Settings', css: { fontSize: '17px' } }),
      section('Look', [el('label', { class: 'lbl', for: 'set-theme', text: 'Theme' }), themeSel, el('div', { class: 'row', css: { flexWrap: 'nowrap', marginTop: '8px' } }, modeButtons)]),
      askBox,
      section('Keys', [el('label', { class: 'lbl', for: 'set-lock', text: 'Lock keys after' }), lockSel, el('div', { class: 'row', css: { marginTop: '8px', flexWrap: 'nowrap' } }, [lockNow, passOpen]), cpForm]),
      section('Devices', [devBox, addBtn]),
    ]));
    await drawDevices();
  }

  g.settings = { render: render, dispose: function () {
    var list = disposers.splice(0, disposers.length);
    list.forEach(function (d) { try { d(); } catch (e) { /* the others still run */ } });
  } };
})();
