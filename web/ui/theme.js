(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  var THEMES = ['duck', 'deepfield', 'solarized', 'sepia', 'github', 'mono', 'contrast'];
  var QUERY_MODES = ['light', 'dark'];
  var STORED_MODES = ['light', 'dark', 'auto'];

  function pick(list, value, fallback) {
    for (var i = 0; i < list.length; i++) if (list[i] === value) return list[i];   // the list entry, never the value
    return fallback;
  }
  function fromQuery(query, name) {
    var q = String(query || '');
    if (q.charAt(0) === '?') q = q.slice(1);
    var out;
    q.split('&').forEach(function (pair) {
      var i = pair.indexOf('=');
      if (i > 0 && pair.slice(0, i) === name && out === undefined) out = pair.slice(i + 1);
    });
    return out;
  }
  function prefersDark() {
    return !!(globalThis.matchMedia && globalThis.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  // query: a search string ("?theme=duck&mode=dark"). stored: {theme, mode} from Settings, or undefined.
  // Sets data-theme and data-mode from the entry of the list that matched, never from the text of the query.
  function apply(root, query, stored) {
    stored = stored || {};
    var theme = pick(THEMES, fromQuery(query, 'theme'), null) || pick(THEMES, stored.theme, 'deepfield');
    var mode = pick(QUERY_MODES, fromQuery(query, 'mode'), null) || pick(STORED_MODES, stored.mode, 'auto');
    if (mode === 'auto') mode = prefersDark() ? 'dark' : 'light';
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-mode', mode);
    return { theme: theme, mode: mode };
  }

  g.theme = { apply: apply, THEMES: THEMES };
})();
