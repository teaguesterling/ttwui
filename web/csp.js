(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});

  // The page writes its own Content-Security-Policy metas: a static meta cannot be loosened later, and a second meta
  // can only tighten. This file is the second script of index.html, so the base policy is in place before the rest load.
  // It is the one page file that works at load time (the policy has to come first).
  //   base: every load. No connect-src and no default-src: a page that has no store open holds no key.
  //   open: First run and the add-device load only, because the page must test an address that is not saved yet.
  //   tighten: after the passphrase opens the store, before any device key is used.
  var BASE = "script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; frame-src 'none'; worker-src 'none'; " +
    "media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  var OPEN = "connect-src 'self' http: https:";
  var OPEN_HASHES = ['#first-run', '#add-device'];

  function addMeta(policy) {
    var doc = globalThis.document;
    if (!doc || !doc.head || typeof doc.createElement !== 'function') return null;
    var m = doc.createElement('meta');
    m.setAttribute('http-equiv', 'Content-Security-Policy');
    m.setAttribute('content', policy);
    doc.head.appendChild(m);
    return policy;
  }
  function isOpenHash(hash) { return OPEN_HASHES.indexOf(hash) >= 0; }
  // kind: 'open' (First run, add-device) or anything else for a normal load.
  function apply(kind) { return addMeta(BASE + (kind === 'open' ? '; ' + OPEN : '')); }
  // bases: origins of the saved devices ("http://192.0.2.7:8080"). Adds the ttwui-serve base from the configuration.
  function tighten(bases) {
    var cfg = ns.config && ns.config.transport;
    var list = ["'self'"];
    if (cfg && cfg.base) list.push(cfg.base);
    (bases || []).forEach(function (b) { if (list.indexOf(b) < 0) list.push(b); });
    return addMeta('connect-src ' + list.join(' '));
  }

  ns.csp = { apply: apply, tighten: tighten, isOpenHash: isOpenHash, BASE: BASE };

  var loc = globalThis.location;
  if (globalThis.document && loc) apply(isOpenHash(loc.hash) ? 'open' : 'normal');
})();
