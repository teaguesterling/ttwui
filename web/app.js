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
    // What a lock drops besides the store: the chat view's screen, the not-recorded exchanges of the chat tool, and the session
    // (its context builder reaches every device key). Without this the text and the keys stay in page memory until a reload.
    function forgetSession() {
      var s = ns.app.session;
      try {
        if (ns.ui.chatView && ns.ui.chatView.dispose) ns.ui.chatView.dispose();
      } finally {   // a disposer that throws must not leave the rest of this undone
        try { if (ns.ui.settings && ns.ui.settings.dispose) ns.ui.settings.dispose(); }
        finally {
          try { if (ns.tools.chat && ns.tools.chat.forget) ns.tools.chat.forget(); }
          finally {
            try { if (ns.ui.errors && ns.ui.errors.dispose) ns.ui.errors.dispose(); }   // a pending Unlock click
            finally {
              dropListeners();
              if (s) Object.keys(s).forEach(function (k) { delete s[k]; });
              ns.app.session = undefined;
            }
          }
        }
      }
    }
    var listeners = [];   // the page-wide listeners that enter() adds; a lock removes them, so each unlock leaves one of each
    function dropListeners() { listeners.splice(0).forEach(function (l) { l[0].removeEventListener(l[1], l[2]); }); }
    var locked = new WeakSet();   // the stores a lock has closed: a tap after it arms no timer for them
    function lockNow(st) { clearTimeout(ns.app.lockTimer); locked.add(st); try { forgetSession(); } finally { st.lock(); state = null; showUnlock(); } }   // also for a store that First run opened
    function lockLater(st) {
      if (locked.has(st)) return;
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
      // What the views share after unlock: the open state, one transport that reads each device from the store, the device
      // the person chose in the Devices menu, and the calls that move the lock time and the policy.
      var session = ns.app.session = {
        state: st,
        choice: 'best',
        transport: ns.backends.transport.makeTransport({ getBackend: function (id) { return st.backends.get(id); } }),
        // The tool context for one saved device (what the chat view hands to chat.run). It adds, for the tools:
        //   settings  the store's settings (askBeforeModelChange), roles (the role to model map), threads,
        //   environ   every saved device's key under its name (KITCHEN_KEY), so the scrub rule cuts a key typed into a prompt.
        // The view adds confirm and signal. No key accessor is here: only the unlock button adds one (ui/errors.js, unlockDevice).
        ctxFor: async function (id) {
          var b = await st.backends.get(id);
          if (!b) throw Object.assign(new Error('no such device'), { code: 'unknown-backend' });
          var environ = {};
          // Two ids can give one name (my-dev, my_dev, MY-DEV). A name that is taken gets _2, _3, ... so no key is dropped.
          (await st.backends.list()).forEach(function (d) {
            var base = String(d.id).toUpperCase().replace(/[^A-Z0-9]+/g, '_'), name = base + '_KEY', n = 1;
            while (Object.prototype.hasOwnProperty.call(environ, name)) name = base + '_' + (++n) + '_KEY';
            environ[name] = d.key;
          });
          var roles = {};
          (await st.roles.list()).forEach(function (r) { roles[r.role] = r.model; });
          return {
            backend: { id: b.id, name: b.name || b.id }, backendInfo: { scheme: b.scheme, address: b.address },
            transport: session.transport, threads: st.threads, settings: st.settings, roles: roles, environ: environ,
          };
        },
        // Add, change and remove each tighten again, from meta/origins only: a removed origin is blocked at once.
        retighten: async function () { ns.csp.tighten((await st.origins()) || []); },
        lockNow: function () { lockNow(st); },
      };
      var AREAS = ['chat', 'tools', 'status', 'manage', 'settings'];
      function areaFromHash() {
        var a = String(loc.hash || '').slice(1);
        return AREAS.indexOf(a) >= 0 ? a : 'chat';
      }
      function paint() {
        var area = areaFromHash();
        var main = ns.ui.shell.render(root, { area: area, onDevices: function () { toggleDevices(main); } });
        if (area === 'chat') {
          ns.ui.chatView.render(main, { session: session })
            .catch(function () { main.appendChild(ns.ui.shell.el('p', { id: 'chat-error', class: 'bad', text: 'The chat could not be shown.' })); });
        }
        if (area === 'settings') {
          ns.ui.settings.render(main, { session: session, root: root, rearm: function () { lockLater(st); }, lockNow: session.lockNow, retighten: session.retighten })
            .catch(function () { main.appendChild(ns.ui.shell.el('p', { id: 'settings-error', class: 'bad', text: 'Settings could not be shown.' })); });
        }
      }
      function toggleDevices(main) {
        var open = main.querySelector('#devices-sheet');
        if (open) { open.remove(); return; }
        var host = ns.ui.shell.el('section', { id: 'devices-sheet', 'aria-label': 'Devices' });
        main.insertBefore(host, main.firstChild);
        ns.ui.devicesMenu.render(host, { session: session, onClose: function () { host.remove(); if (ns.ui.chatView.refresh) ns.ui.chatView.refresh(); } })
          .catch(function () { host.appendChild(ns.ui.shell.el('p', { class: 'bad', text: 'The devices could not be listed.' })); });
      }
      paint();
      function listen(target, type, fn) { target.addEventListener(type, fn); listeners.push([target, type, fn]); }
      listen(globalThis, 'hashchange', function () { if (state === st) paint(); });
      listen(root, 'pointerdown', function () { lockLater(st); });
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
        onDone: async function (st3) {
          // the form closes: tighten from meta/origins only, lock the store, then a normal load
          var list = [];
          try { list = (await st3.origins()) || []; } catch (e) { /* tighten to nothing */ }
          st3.lock();
          ns.csp.tighten(list);
          loc.hash = '';
          loc.reload();
        },
      });
      return;
    }
    showUnlock();
  }

  ns.app = { boot: boot, provider: undefined, lockTimer: undefined, session: undefined };
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () { boot(); });
})();
