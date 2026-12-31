(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  // Text from a device goes to a person only through this. Every code point of the classes Cc, Cf (bidi
  // overrides, zero width, tag characters), Zl, Zp, Co and Cn goes. This is stronger than `printable` in
  // bin/tiinylib.py @ 8bb899e, which replaces [\x00-\x1f\x7f-\x9f] with a space: here a deleted character joins the words.
  g.printable = function printable(x) {
    return String(x).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}]/gu, '');
  };
})();
