(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  // fnmatch for the patterns of the names file: * and ? only, the rest is literal.
  function globToRegex(glob) {
    var re = '';
    for (var i = 0; i < glob.length; i++) {
      var c = glob[i];
      if (c === '*') re += '.*';
      else if (c === '?') re += '.';
      else re += c.replace(/[\\^$.*+?()[\]{}|\/-]/g, '\\$&');
    }
    return new RegExp('^' + re + '$', 's');
  }

  // Source: secret_name (bin/tiinylib.py @ 8bb899e). Names that start with an own prefix are never secrets.
  function secretName(name, names) {
    for (var i = 0; i < names.ownPrefixes.length; i++) {
      if (name.indexOf(names.ownPrefixes[i]) === 0) return false;
    }
    var upper = name.toUpperCase();
    return names.patterns.some(function (p) { return globToRegex(p).test(upper); });
  }

  // Source: scrub, URL_PASSWORD. Returns the text with each secret value replaced by [NAME].
  g.scrub = function scrub(text, environ, names) {
    names = names || ns.data.scrubNames;
    var found = [];
    Object.keys(environ)
      .sort(function (a, b) { return environ[b].length - environ[a].length; })   // longest value first (stable)
      .forEach(function (name) {
        var value = environ[name];
        if (value.length >= names.min && text.indexOf(value) >= 0 && secretName(name, names)) {
          text = text.split(value).join('[' + name + ']');
          found.push(name);
        }
      });
    var urls = 0;
    text = text.replace(/(:\/\/[^\/\s:@]+:)[^\/\s@]+@/g, function (all, head) {
      urls++;
      return head + '[password]@';
    });
    if (urls) found.push('a-password-in-a-URL');
    return { text: text, found: found.sort() };
  };
})();
