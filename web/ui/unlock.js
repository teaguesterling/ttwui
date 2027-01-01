(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  // ctx: {openState(pass), onDone(state), eraseAll(), onErased()}
  // Threads are sealed under the passphrase: a forgotten passphrase loses them, and this page says so.
  function render(root, ctx) {
    var el = ns.ui.shell.el;
    ns.ui.shell.clear(root);
    root.appendChild(ns.ui.shell.topBar({ tag: 'Keys are locked' }));

    var pass = el('input', { class: 'in', id: 'un-pass', type: 'password', autocomplete: 'off', 'aria-label': 'Passphrase', 'aria-describedby': 'un-error' });
    var error = el('div', { class: 'note bad', id: 'un-error', role: 'alert' });
    var go = el('button', { class: 'btn p', id: 'un-go', type: 'button', text: 'Unlock' });
    var erase = el('button', { class: 'btn d', id: 'un-erase', type: 'button', text: 'Erase everything and start again' });
    var yes = el('button', { class: 'btn d', id: 'un-erase-yes', type: 'button', text: 'Yes, erase everything' });
    var no = el('button', { class: 'btn', id: 'un-erase-no', type: 'button', text: 'No, keep it' });
    var confirm = el('div', { class: 'note bad', id: 'un-confirm', role: 'alertdialog' }, [
      el('p', { text: 'This removes every saved device, key and thread from this browser. It cannot be undone.' }),
      el('div', { css: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, [yes, no]),
    ]);

    root.appendChild(el('div', { css: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '560px' } }, [
      el('div', {}, [
        el('h1', { text: 'Unlock your keys', css: { fontSize: '22px' } }),
        el('p', { class: 'mute', text: 'Your passphrase opens the keys saved in this browser.' }),
      ]),
      el('div', {}, [el('label', { class: 'lbl', for: 'un-pass', text: 'Passphrase' }), pass]),
      error,
      go,
      el('div', { class: 'note', css: { marginTop: '12px' } }, [
        el('p', { class: 'small', text: 'Forgot the passphrase? There is no way to recover it. You can erase everything saved in this browser and start again. Saved threads are lost.' }),
        erase, confirm,
      ]),
    ]));

    var hide = ns.ui.shell.setHidden;
    hide(error, true);
    hide(confirm, true);
    function show(text, id) { error.id = id || 'un-error'; error.textContent = ''; error.appendChild(el('p', {}, [el('b', { text: text })])); hide(error, false); pass.style.borderColor = 'var(--bad)'; }

    async function attempt() {
      var typed = pass.value;
      hide(error, true);
      try {
        var state = await ctx.openState(typed);
        typed = '';
        pass.value = '';
        await ctx.onDone(state);
      } catch (e) {
        typed = '';
        pass.value = '';
        if (e && e.code === 'origins-missing') {
          show('The list of saved device addresses is missing or damaged, so ttwui will not call any device. Erase everything and add the devices again.', 'origins-error');
        } else {
          show(e && e.code === 'wrong-passphrase'
            ? 'That passphrase did not open your keys. Check Caps Lock and the keyboard language, then try again.'
            : 'The keys could not be opened.');
        }
      }
    }
    go.addEventListener('click', attempt);
    pass.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') attempt(); });
    erase.addEventListener('click', function () { hide(confirm, false); });
    no.addEventListener('click', function () { hide(confirm, true); });
    yes.addEventListener('click', async function () { await ctx.eraseAll(); await ctx.onErased(); });
    return { pass: pass };
  }

  g.unlock = { render: render };
})();
