(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});

  // Boot, on DOMContentLoaded only. The order matters for the keys:
  //   1. no store yet: reload at #first-run (the load that may test an address that is not saved)
  //   2. #add-device: only the add-device form; no saved device key is read
  //   3. otherwise Unlock; after the passphrase opens the store, tighten the policy BEFORE any device key is read
  async function boot() {
    var doc = globalThis.document;
    var root = doc.getElementById('app');
    var loc = globalThis.location;
    var store = ns.state.store;
    var provider = ns.app.provider;     // tests may set it
    ns.ui.theme.apply(root, loc.search, undefined);

    var started = await store.hasAccount(provider);
    var state;
    function lockNow(st) { clearTimeout(ns.app.lockTimer); st.lock(); if (state === st) { state = null; showUnlock(); } }
    function lockLater(st) {
      clearTimeout(ns.app.lockTimer);
      function arm(mins) {
        var ms = Math.max(0.01, Number(mins) || 15) * 60000;
        ns.app.lockTimer = setTimeout(function () { lockNow(st); }, ms);
      }
      // If the read fails (the store was locked before it answered), the default time applies and no rejection escapes.
      st.settings.get('lockMinutes').then(arm, function () { arm(15); });
    }
    function dropHash() { if (globalThis.history && globalThis.history.replaceState) globalThis.history.replaceState(null, '', loc.pathname + loc.search); }
    async function enter(st) {
      state = st;
      dropHash();                  // a refresh must be a normal load, not another open one
      var s = await st.settings.get('theme');
      var m = await st.settings.get('mode');
      ns.ui.theme.apply(root, loc.search, { theme: s, mode: m });
      lockLater(st);
      function areaFromHash() {
        var a = String(loc.hash || '').slice(1);
        return ['chat', 'tools', 'status', 'manage'].indexOf(a) >= 0 ? a : 'chat';
      }
      ns.ui.shell.render(root, { area: areaFromHash() });
      globalThis.addEventListener('hashchange', function () { if (state === st) ns.ui.shell.render(root, { area: areaFromHash() }); });
      root.addEventListener('pointerdown', function () { lockLater(st); });
    }
    function showUnlock() {
      ns.ui.unlock.render(root, {
        openState: async function (p) {
          var st = await store.openState({ provider: provider, password: p });
          // Only the sealed origins document is read here; no backends/<id> document is opened before tighten.
          // Any failure after the store is open (a missing or malformed document) locks the store first, then tightens to nothing.
          try {
            var origins = await st.origins();
            if (origins === null && await st.hasBackends()) throw new Error('the origins document is missing');   // never rebuilt from the keys
            ns.csp.tighten(origins || []);
          } catch (e) {
            st.lock();                                       // first: a throwing tighten must not leave the store open
            try { ns.csp.tighten([]); } catch (e2) { /* the store is locked and the page makes no device call */ }
            throw Object.assign(new Error('the origins document is missing or malformed'), { code: 'origins-missing' });
          }
          return st;
        },
        onDone: async function (st) {
          if (await st.hasKeys()) await enter(st); else showFirstRun(st);
        },
        eraseAll: function () { return store.eraseAll(provider); },
        onErased: function () { loc.hash = '#first-run'; loc.reload(); },
      });
    }
    function showFirstRun(st) {
      ns.ui.firstRun.render(root, {
        mode: 'first-run', state: st, onOpened: lockLater,
        createState: function (p) { return store.openState({ provider: provider, password: p, create: true }); },
        // This document keeps the open policy text (a policy cannot be removed), so a second meta closes it at once.
        onDone: async function (st2) { ns.csp.tighten((await st2.origins()) || []); await enter(st2); },
      });
    }

    if (!started) {
      if (loc.hash !== '#first-run') { loc.hash = '#first-run'; loc.reload(); return; }
      showFirstRun(undefined);
      return;
    }
    if (loc.hash === '#first-run') { dropHash(); loc.reload(); return; }   // there is a store: this is a normal load, not an open one
    if (loc.hash === '#add-device') {
      ns.ui.firstRun.render(root, {
        mode: 'add-device', onOpened: lockLater,
        openState: function (p) { return store.openState({ provider: provider, password: p }); },
        onDone: function () {
          ns.csp.tighten([]);                              // the form closes: tight policy, then a normal load
          loc.hash = '';
          loc.reload();
        },
      });
      return;
    }
    showUnlock();
  }

  ns.app = { boot: boot, provider: undefined, lockTimer: undefined };
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () { boot(); });
})();
