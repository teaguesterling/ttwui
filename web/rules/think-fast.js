(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  var MODES = ['default', 'think', 'no-think', 'fast'];

  // Source: bin/ttt ask and chat (--think, --no-think, --fast, MAXTOK), Device.chat (the two spellings).
  // One mode value holds the last of the flags, so two cannot be asked at once.
  g.thinkFast = function thinkFast(opts) {
    var mode = opts.mode;
    if (MODES.indexOf(mode) < 0) throw new Error('mode must be one of ' + MODES.join(', '));
    var think, role = null;
    if (mode === 'think') { think = true; role = 'smart'; }
    else if (mode === 'no-think') { think = false; }
    else if (mode === 'fast') { think = false; role = 'fast'; }
    else { think = opts.command === 'ask' ? false : null; }
    var maxTokens = opts.maxTokens != null ? opts.maxTokens : (think ? 16384 : 1200);
    var fragment = {};
    if (think !== null) {
      fragment.chat_template_kwargs = { enable_thinking: think };
      if (think === false) fragment.enable_thinking = false;
    }
    return { think: think, role: role, maxTokens: maxTokens, fragment: fragment };
  };
})();
