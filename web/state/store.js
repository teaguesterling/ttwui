(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.state = ns.state || {});

  // The page's state: sealed devices and threads, plain roles and settings, in a utote store that lives in this
  // browser (the local provider). The manifest is the object bundled in data.js; the page never fetches it.
  var NAMESPACE = 'local/ttwui/this-browser';
  var DEFAULTS = { theme: 'deepfield', mode: 'auto', lockMinutes: 15, askBeforeModelChange: 'unload', timeoutSeconds: 60, maxTokens: 1200, cutoff: 'error' };
  var MIN_LENGTH = 8;
  var ID = /^[A-Za-z0-9_-]{1,64}$/;
  var META_KEY = 'meta/origins';

  function fail(code, message) { return Object.assign(new Error(message), { code: code }); }
  function utote() { return ns.state.utote; }
  function manifest() { return ns.data.manifest; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // The same text the key derivation uses: NFKC, then trim (utote unlock.js, typedPassword).
  function typedText(p) { return typeof p === 'string' ? p.normalize('NFKC').trim() : ''; }

  // Owner decision: 8 characters at least, counted on the typed text, and not one of the 1000 most common passwords.
  // The messages never hold the passphrase. The list is a screen, not a guarantee.
  function checkPassphrase(p) {
    var typed = typedText(p);
    if (Array.from(typed).length < MIN_LENGTH) throw fail('short-passphrase', 'The passphrase needs at least ' + MIN_LENGTH + ' characters.');
    var list = ns.state.blocklist && ns.state.blocklist.words;
    if (!list) throw fail('no-blocklist', 'The list of common passwords is missing.');
    var folded = typed.toLowerCase();
    for (var i = 0; i < list.length; i++) {
      if (list[i].normalize('NFKC').trim().toLowerCase() === folded) throw fail('common-passphrase', 'That passphrase is on a list of common passwords. Choose another.');
    }
    return p;
  }

  function defaultProvider() {
    var U = utote();
    return new U.LocalProvider(U.indexedDbBackend('ttwui'));
  }
  function sealedNames(m) {
    return Object.keys(m.needs.docs).filter(function (n) { return n !== 'keyring' && m.needs.docs[n].sealed !== false; });
  }
  function plainNames(m) {
    return Object.keys(m.needs.docs).filter(function (n) { return n !== 'keyring' && m.needs.docs[n].sealed === false; });
  }
  function keyed(m) {
    var out = {};
    sealedNames(m).forEach(function (n) { out[n] = {}; });
    return out;
  }
  function newStore(provider) {
    var U = utote();
    return new U.Store({ token: 'local', host: 'localhost', ns: NAMESPACE, transport: provider.fetch });
  }
  // The store, with the manifest passed to exactly two calls: provider.init and store.pin.
  async function connect(provider) {
    var m = manifest();
    await provider.init(NAMESPACE, m);
    var store = newStore(provider);
    await store.pin(m);
    return store;
  }
  async function kvGet(store, name) {
    var r = await store.kv.get(name);
    return r.exists ? JSON.parse(r.data()) : undefined;
  }

  // Is there an account in this browser? Answered before any passphrase is typed (First run or Unlock).
  async function hasAccount(provider) {
    provider = provider || defaultProvider();
    var store = await connect(provider);
    return (await kvGet(store, 'account')) !== undefined;
  }

  // unlock.js and pairing.js open two IndexedDB databases (ds-unlock for a device copy, ds-pair for pairing secrets) even
  // with accept: []. This page keeps no device copy and no pairing, so both stay empty; they are deleted after each open.
  function dropLibraryDbs() {
    var idb = globalThis.indexedDB;
    if (!idb || typeof idb.deleteDatabase !== 'function') return;
    ['ds-unlock', 'ds-pair'].forEach(function (name) { try { idb.deleteDatabase(name); } catch (e) { /* best effort */ } });
  }

  function lockedError() { return fail('locked', 'The store is locked. Type the passphrase to open it.'); }

  function makeState(store) {
    var open = true;
    function live() { if (!open) throw lockedError(); return store; }
    function collection(name, prefix, plain) {
      function key(id) { if (typeof id !== 'string' || !ID.test(id)) throw fail('bad-id', 'An id has 1 to 64 letters, digits, - or _.'); return prefix + '/' + id; }
      return {
        async get(id) { var r = await live().docs(name).get(key(id)); return r.exists ? r.data() : undefined; },
        // a sealed collection takes a function; a plain one takes the new body
        async put(id, value) {
          if (plain) await live().docs(name).set(key(id), value);
          else await live().docs(name).update(key(id), function () { return value; });
        },
        async remove(id) { var r = await live().docs(name).get(key(id)); if (r.exists) await live().docs(name).remove(key(id)); },
        async list() {
          var items = await live().docs(name).list({ prefix: prefix + '/', bodies: true });
          return items.map(function (i) { return { id: i.key.slice(prefix.length + 1), data: i.data() }; });
        },
      };
    }
    function originOf(b) { return b.scheme + '://' + b.address; }
    async function readOrigins() { var r = await live().docs('meta').get(META_KEY); return r.exists ? r.data().origins.slice() : null; }
    async function writeOrigins(list) { await live().docs('meta').update(META_KEY, function () { return { origins: list }; }); }
    async function dropOrigin(o) {
      var left = (await back.list()).map(function (x) { return originOf(x.data); });
      if (left.indexOf(o) >= 0) return;
      var cur = await readOrigins();
      if (cur) await writeOrigins(cur.filter(function (x) { return x !== o; }));
    }
    var back = collection('backends', 'backends');
    var thr = collection('threads', 'threads');
    var rol = collection('roles', 'roles', true);
    var state = {
      // The origins of the saved devices ("http://192.0.2.7:8080") are one sealed document, meta/origins, that holds no key.
      // The page reads it, and only it, to tighten the policy before any device document is opened.
      // Order: on put the origin is written first, on remove the backend goes first. A crash leaves an extra origin, never a missing one.
      async origins() {
        var r = await live().docs('meta').get(META_KEY);
        return r.exists ? r.data().origins.slice() : null;
      },
      async hasBackends() { return (await live().docs('backends').list({ prefix: 'backends/' })).length > 0; },   // keys only: no document is opened
      backends: {
        get: back.get,
        async remove(id) {
          var old = await back.get(id);
          if (!old) return;
          await back.remove(id);
          await dropOrigin(originOf(old));
        },
        async put(b) {
          var o = originOf(b);
          var cur = (await readOrigins()) || [];
          if (cur.indexOf(o) < 0) await writeOrigins(cur.concat([o]));
          await back.put(b.id, b);
        },
        // Change a saved device: a new key or name. A saved device keeps its address, because the device's key must go only to
        // the origin it was saved with: a new address, or another saved device's address, is refused here, not only in the page.
        async change(b) {
          var old = await back.get(b.id);
          if (!old) throw fail('unknown-device', 'No such saved device.');
          if (originOf(b) !== originOf(old)) throw fail('origin-not-allowed', 'A saved device keeps its address. Remove it and add it again to use another address.');
          await state.backends.put(b);
        },
        async list() { return (await back.list()).map(function (x) { return x.data; }); },
      },
      threads: {
        get: thr.get, put: thr.put, remove: thr.remove,
        async list() { return (await thr.list()).map(function (x) { return Object.assign({ id: x.id }, x.data); }); },
      },
      roles: {
        async put(role, model) { await rol.put(role, { model: model }); },
        async remove(role) { await rol.remove(role); },
        async list() { return (await rol.list()).map(function (x) { return { role: x.id, model: x.data.model }; }); },
      },
      settings: {
        async get(name) {
          if (!has(DEFAULTS, name)) throw fail('bad-setting', 'No such setting.');
          var v = await kvGet(live(), 'setting/' + name);
          return v === undefined ? DEFAULTS[name] : v;
        },
        async set(name, value) {
          if (!has(DEFAULTS, name)) throw fail('bad-setting', 'No such setting.');
          await live().kv.set('setting/' + name, JSON.stringify(value));
        },
      },
      // Re-seals the account under a new passphrase (utote changePassword: it opens the store copy with the old passphrase and the
      // Secret Key, then seals the same data under the new one). The new passphrase goes through the same checks as First run.
      // No message holds either passphrase.
      async changePassphrase(oldPassphrase, newPassphrase) {
        var s = live();
        checkPassphrase(newPassphrase);
        var secretKey = await kvGet(s, 'secretKey');
        try {
          await utote().changePassword(s, { oldPassword: oldPassphrase, password: newPassphrase, secretKey: secretKey });
        } catch (e) {
          if (e && (e.code === 'wrong_secret' || e.code === 'bad_input')) throw fail('wrong-passphrase', 'That passphrase did not open the store.');
          throw e;
        }
      },
      hasKeys: function () { return state.hasBackends(); },
      lock() { open = false; store = null; },
    };
    return state;
  }

  // Opens the store with the typed passphrase. `create: true` is First run: it sets the account up (the library makes the
  // account id and the Secret Key with crypto.getRandomValues; they are kept unsealed in kv, so the person types only the
  // passphrase). Without it the account must exist. The passphrase is used once here and not kept.
  async function openState(opts) {
    opts = opts || {};
    var provider = opts.provider || defaultProvider();
    var U = utote();
    var m = manifest();
    if (opts.create) checkPassphrase(opts.password);   // before anything is written
    var store = await connect(provider);
    var account = await kvGet(store, 'account');
    var common = { collections: keyed(m), plain: plainNames(m), accept: [] };   // accept: [] keeps no device copy: the passphrase is typed on each visit
    if (opts.create) {
      if (account !== undefined) throw fail('already-set-up', 'A store already exists in this browser.');
      var made = await U.setUp(store, Object.assign({ password: opts.password }, common));
      await store.kv.set('account', JSON.stringify(made.kit.account));
      await store.kv.set('secretKey', JSON.stringify(made.kit.secretKey));
      dropLibraryDbs();
      return makeState(store);
    }
    if (account === undefined) throw fail('not-set-up', 'No store has been set up in this browser.');
    var secretKey = await kvGet(store, 'secretKey');
    try {
      await U.unlock(store, Object.assign({
        ui: { askSecret: async function () { return { account: account, password: opts.password, secretKey: secretKey }; } },
      }, common));
    } catch (e) {
      if (e && (e.code === 'wrong_secret' || e.code === 'bad_input')) throw fail('wrong-passphrase', 'That passphrase did not open the store.');
      throw e;
    }
    dropLibraryDbs();
    return makeState(store);
  }

  // Erase everything: every collection, the kv settings, the account id and the Secret Key, and the version floors that the
  // library keeps in localStorage (a left-over floor would look like a rollback to the next store). No passphrase needed.
  async function eraseAll(provider) {
    provider = provider || defaultProvider();
    await provider.backend.clear();
    dropLibraryDbs();
    var ls = globalThis.localStorage;
    if (ls) {
      var names = [];
      for (var i = 0; i < ls.length; i++) names.push(ls.key(i));
      names.forEach(function (n) { if (n && (n.indexOf('ds-') === 0 || n.indexOf('ds:') === 0)) ls.removeItem(n); });   // floors, rights and the cached copies of documents
    }
  }

  g.store = { openState: openState, checkPassphrase: checkPassphrase, hasAccount: hasAccount, eraseAll: eraseAll };
})();
