(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  // The text that stands next to a new passphrase: here, and next to a passphrase change in Settings.
  var NEW_PASSPHRASE_NOTE = 'It locks your keys and threads in this browser. You type it when you come back. ' +
    'If you lose this passphrase, your saved threads are lost. There is no lockout and no recovery. ' +
    'This is not two-factor protection: someone who has a copy of this browser\'s storage can try to guess the passphrase, ' +
    'so choose a long one. The passphrase needs at least 8 characters, and a list of common passwords is refused. ' +
    'That list is a screen, not a guarantee.';

  // The words for each way a connection test can end (UI design, First run: show the result in words; Errors).
  var RESULT = {
    ok: 'Connected. The device answered and accepted the key.',
    'key-rejected': 'The device did not accept the key. Check the key and try again.',
    unreachable: 'ttwui could not reach the device. Check the address and that the device is on.',
    'device-locked': 'The device is locked or not answering. Unlock it and try again.',
    timeout: 'The device did not answer in time.',
  };
  function resultText(e) {
    if (e && e.code === 'bad-key') return 'The key has a character that a key cannot hold. Paste it again.';
    if (e && RESULT[e.code]) return RESULT[e.code];
    if (e && typeof e.code === 'string' && /^(bad-|short-|common-)/.test(e.code)) return e.message;
    return 'The connection test failed.';
  }

  // "http://host:port" or "host:port" -> {scheme, address}. Only http and https; the address grammar is checkAddress.
  function parseAddress(text) {
    var t = String(text || '').trim();
    var scheme = 'http';
    var m = /^(https?):\/\/(.*)$/i.exec(t);
    if (m) { scheme = m[1].toLowerCase(); t = m[2]; }
    return { scheme: scheme, address: ns.backends.address.checkAddress(t.replace(/\/+$/, '')) };
  }
  // The scheme and the port stay in the id: http://h:p and https://h:p are two devices with two keys (CISO F8), and two
  // devices on one host (different ports) must not replace each other. No data saved before this id exists, so none is migrated.
  function backendId(scheme, address) {
    return ((scheme + '-' + address).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '')) || 'device';
  }

  // A test with a backend that is not saved: the transport reads it from this closure, and the key goes only to that address.
  // signal: optional; a lock aborts a test that is still waiting (Settings).
  async function testConnection(scheme, address, key, signal) {
    var tmp = { id: 'test', scheme: scheme, address: address, key: key };
    var transport = ns.backends.transport.makeTransport({ getBackend: function (id) { return id === 'test' ? tmp : undefined; } });
    await ns.backends.device.deviceJson({ transport: transport, backend: { id: 'test' }, signal: signal }, 'v1', '/models', { timeoutMs: 15000 });
  }

  // ctx: {mode: 'first-run'|'add-device', state?: State, createState(pass), openState(pass), onDone(state), onCancel?}
  function render(root, ctx) {
    var el = ns.ui.shell.el;
    var adding = ctx.mode === 'add-device';
    var needPass = !ctx.state;
    ns.ui.shell.clear(root);
    root.appendChild(ns.ui.shell.topBar({ tag: adding ? 'Add a device' : undefined }));

    var addr = el('input', { class: 'in', id: 'fr-address', type: 'text', placeholder: 'http://my-device.local', autocomplete: 'off', 'aria-label': 'Device address' });
    var key = el('input', { class: 'in', id: 'fr-key', type: 'password', autocomplete: 'off', placeholder: 'Paste the key', 'aria-label': 'Device key' });
    var pass = el('input', { class: 'in', id: 'fr-pass', type: 'password', autocomplete: 'off', 'aria-label': 'Passphrase' });
    var result = el('div', { id: 'fr-result', role: 'status', 'aria-live': 'polite', class: 'small' });
    var test = el('button', { class: 'btn', id: 'fr-test', type: 'button', text: 'Test connection' });
    var save = el('button', { class: 'btn p', id: 'fr-save', type: 'button', text: adding ? 'Add device' : 'Connect' });

    var passText = adding
      ? 'Type the passphrase that opens the keys in this browser.'
      : NEW_PASSPHRASE_NOTE;
    var passBlock = el('div', { id: 'fr-pass-block' }, [
      el('label', { class: 'lbl', for: 'fr-pass', text: adding ? 'Passphrase' : '3. Make a passphrase' }), pass,
      el('p', { id: 'fr-pass-note', class: 'small mute', text: passText, css: { marginTop: '4px' } }),
    ]);
    if (!needPass) passBlock.hidden = true;

    var box = el('div', { css: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '560px' } }, [
      el('div', {}, [
        el('h1', { text: adding ? 'Add a device' : 'Connect your first device', css: { fontSize: '22px' } }),
        el('p', { class: 'mute', text: adding ? 'The address and the key of the new device.' : 'Three things, then you can chat with it.' }),
      ]),
      el('div', {}, [el('label', { class: 'lbl', for: 'fr-address', text: '1. Device address' }), addr,
        el('p', { class: 'small mute', text: 'It is on the device\'s settings page.', css: { marginTop: '4px' } })]),
      el('div', {}, [el('label', { class: 'lbl', for: 'fr-key', text: '2. Device key' }), key,
        el('p', { class: 'small mute', text: 'Paste it once. ttwui never shows it again.', css: { marginTop: '4px' } })]),
      passBlock,
      el('div', { class: 'row', css: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, [test, save]),
      result,
    ]);
    root.appendChild(box);

    function say(text, bad) { result.textContent = text; result.className = 'small' + (bad ? ' bad' : ''); }
    function read() {
      var a = parseAddress(addr.value);
      return { scheme: a.scheme, address: a.address, key: ns.backends.address.checkKey(key.value) };
    }

    test.addEventListener('click', async function () {
      try {
        var d = read();
        say('Testing the connection…');
        await testConnection(d.scheme, d.address, d.key);
        say(RESULT.ok);
      } catch (e) { say(resultText(e), true); }
    });

    save.addEventListener('click', async function () {
      var typed = pass.value;
      try {
        var d = read();
        if (!ctx.state) {
          if (!adding) ns.state.store.checkPassphrase(typed);          // refused before anything is made
          ctx.state = adding ? await ctx.openState(typed) : await ctx.createState(typed);
          passBlock.hidden = true;
          if (ctx.onOpened) ctx.onOpened(ctx.state);          // the open store is locked again after the lock time, whatever happens next
        }
        typed = '';
        pass.value = '';                                                // the passphrase is not kept past the open window
        say('Testing the connection…');
        await testConnection(d.scheme, d.address, d.key);
        await ctx.state.backends.put({ id: backendId(d.scheme, d.address), name: backendId(d.scheme, d.address), kind: 'device', scheme: d.scheme, address: d.address, key: d.key });
        key.value = '';                                                 // a key is not shown again after the save
        d = null;
        say(RESULT.ok);
        await ctx.onDone(ctx.state);
      } catch (e) {
        typed = '';
        if (e && e.code === 'wrong-passphrase') pass.value = '';
        say(resultText(e), true);
      }
    });
    return { addr: addr, key: key, pass: pass };
  }

  g.firstRun = { render: render, testConnection: testConnection, parseAddress: parseAddress, backendId: backendId, resultText: resultText, NEW_PASSPHRASE_NOTE: NEW_PASSPHRASE_NOTE };
})();
