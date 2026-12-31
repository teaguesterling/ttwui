(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  var LEVELS = ['ok', 'warn', 'error', 'fail'];
  var CUT_CODE = 4;

  // Source: cutoff, cut_warning, cut_exit (bin/tiinylib.py @ 8bb899e), Device.ask (no content is another error).
  g.answerCut = function answerCut(o) {
    var level = LEVELS.indexOf(o.level) >= 0 ? o.level : 'error';
    var cut = o.finishReason === 'length' && !!o.hasContent;
    var notice = null;
    var exitCode = 0;
    if (cut && level !== 'ok') {
      notice = 'the answer stops at the limit of ' + o.limit + ' tokens. Give more with a higher max_tokens.';
      if (level === 'error' || level === 'fail') exitCode = CUT_CODE;
    }
    // Level fail also withholds the answer: cut_exit() ends ttt before the answer is printed.
    return { cut: cut, level: level, exitCode: exitCode, withhold: cut && level === 'fail', notice: notice };
  };
})();
