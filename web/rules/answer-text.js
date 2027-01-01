(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  // The text of a model's answer (and its reasoning) goes to a person, to the clipboard and into the next request only
  // through this. It keeps \n and \t, which an answer needs, and removes every other C0 control (ESC, CR, NUL, ...), DEL,
  // the C1 controls, the bidi overrides U+202A to U+202E and the bidi isolates U+2066 to U+2069. `printable` is stronger
  // but also deletes \n and \t, so it serves names and error texts, not answers (PR 11 review F2).
  var REMOVE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
  g.answerText = function answerText(x) {
    return String(x).replace(REMOVE, '');
  };
})();
