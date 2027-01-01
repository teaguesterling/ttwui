(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  // The Confirm a load sheet (layout ConfirmLoad.html). make(host, opts) returns what a chat run needs:
  //   confirm(notice, info) -> Promise<boolean>   the ctx.confirm of the tools: asked by ensureLoaded when a load needs a yes
  //   progress(p)                                 the onProgress of ensureLoaded: shows the load as it goes
  //   finish()                                    takes the sheet away (the answer began, or the run ended)
  //   dismiss()                                   finish(), and a question still open is answered No (a lock)
  //   unloaded()                                  the model the device was asked to unload, for message 8
  // opts: {onCancel()} is called when the person cancels a load that is in progress (it aborts the run).
  // A No before the load sends nothing: the tool throws declined and no start call is made.
  // Every text from a device (model ids, the notice) goes in through textContent.
  function make(host, opts) {
    opts = opts || {};
    var el = ns.ui.shell.el;
    var sheet = null;
    var lastUnload = null;
    var onKey = null;
    var settle = null;   // answers the open question with a No (a lock calls dismiss)

    function close() {
      if (onKey) { globalThis.document.removeEventListener('keydown', onKey); onKey = null; }
      if (sheet && sheet.parentNode) sheet.parentNode.removeChild(sheet);
      sheet = null;
    }

    function confirm(notice, info) {
      info = info || {};
      var model = info.model || 'the model';
      var device = info.device || 'the device';
      lastUnload = info.unload || null;
      close();
      return new Promise(function (resolve) {
        var yes = el('button', { class: 'btn p', id: 'cl-yes', type: 'button', text: info.unload ? 'Unload ' + info.unload + ' and load ' + model : 'Load ' + model, css: { minHeight: '44px' } });
        var no = el('button', { class: 'btn', id: 'cl-cancel', type: 'button', text: 'Cancel', css: { minHeight: '44px' } });
        var status = el('p', { id: 'cl-progress', role: 'status', 'aria-live': 'polite', class: 'small' });
        var kids = [
          el('h2', { id: 'cl-title', text: info.unload ? device + ' must unload a model to load ' + model : device + ' must load ' + model, css: { fontSize: '18px' } }),
          el('p', { class: 'small mute', id: 'cl-notice', text: String(notice || '') }),
        ];
        if (info.unload) {
          kids.push(el('div', { class: 'note warn', id: 'cl-unload' }, [el('p', { class: 'small' }, [
            el('b', { text: device + ' will unload ' + info.unload + '.' }), ' A chat that uses it loads it again on its next message. Each load takes time.',
          ])]));
        }
        kids.push(status, el('div', { class: 'row' }, [yes, no]));
        sheet = el('section', { class: 'sheet', id: 'confirm-load', role: 'dialog', 'aria-labelledby': 'cl-title', 'aria-modal': 'true', 'data-model': model }, kids);
        host.appendChild(sheet);
        var answered = false;
        function answer(v) { if (answered) return; answered = true; settle = null; resolve(v); }
        settle = function () { answer(false); };
        yes.addEventListener('click', function () {
          yes.hidden = true; yes.style.display = 'none';
          status.textContent = 'Loading ' + model + '…';
          answer(true);
        });
        // Cancel before the load is a No (nothing is sent). After Yes it stops the load in progress.
        function cancel() {
          if (!answered) { close(); answer(false); return; }
          close();
          if (opts.onCancel) opts.onCancel();
        }
        no.addEventListener('click', cancel);
        onKey = function (ev) { if (ev.key === 'Escape') cancel(); };
        globalThis.document.addEventListener('keydown', onKey);
        yes.focus();
      });
    }

    function progress(p) {
      var node = sheet && sheet.querySelector('#cl-progress');
      if (!node) return;
      var n = p && typeof p.progress === 'number' ? Math.round(p.progress <= 1 && p.progress > 0 ? p.progress * 100 : p.progress) : null;
      var model = sheet.getAttribute('data-model');
      node.textContent = 'Loading ' + model + (n === null ? '…' : ' ' + n + '%');
    }

    // A lock: the sheet goes, and a question that is still open is answered No, so the run that waits on it ends and lets go of its context.
    function dismiss() { var s = settle; settle = null; close(); if (s) s(); }

    return { confirm: confirm, progress: progress, finish: close, dismiss: dismiss, unloaded: function () { return lastUnload; } };
  }

  g.confirmLoad = { make: make };
})();
