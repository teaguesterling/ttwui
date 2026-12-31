(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.backends = ns.backends || {});

  // Host name or IPv4, or [IPv6 with an optional %zone], then an optional :port.
  // Source: check_address (bin/tiinylib.py @ 8bb899e); same grammar as parse_target in bin/ttwui-serve.
  var ADDRESS = /^(?:\[([^\[\]]*)\]|([A-Za-z0-9_.-]+))(?::([0-9]{1,5}))?$/;
  var ZONE = /^[A-Za-z0-9_.-]+$/;

  function fail(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }

  function isIPv4(s) {
    var parts = s.split('.');
    return parts.length === 4 && parts.every(function (p) { return /^[0-9]{1,3}$/.test(p) && +p <= 255; });
  }

  // As Python ipaddress.IPv6Address, without a scope: 8 groups, one "::" at most, an IPv4 tail allowed.
  function isIPv6(s) {
    if (!/^[0-9A-Fa-f:.]+$/.test(s)) return false;
    var dbl = s.indexOf('::');
    if (dbl !== s.lastIndexOf('::')) return false;
    var head = dbl < 0 ? s : s.slice(0, dbl);
    var tail = dbl < 0 ? '' : s.slice(dbl + 2);
    var hg = head ? head.split(':') : [];
    var tg = tail ? tail.split(':') : [];
    var groups = hg.concat(tg);
    var n = 0;
    for (var i = 0; i < groups.length; i++) {
      var last = i === groups.length - 1 && (dbl < 0 || tg.length > 0);
      if (/^[0-9A-Fa-f]{1,4}$/.test(groups[i])) n += 1;
      else if (last && isIPv4(groups[i])) n += 2;
      else return false;
    }
    return dbl < 0 ? n === 8 : n <= 7;
  }

  // `addr` when it is a host, IPv4 or [IPv6%zone] with an optional :port. The key is sent to this,
  // so a scheme, user part, path, query or fragment is refused rather than pasted into a URL.
  // The message never quotes the value.
  function checkAddress(addr) {
    var ok = false;
    if (typeof addr === 'string' && addr.length > 0 && addr.length <= 255) {
      var bare = addr.split(':').length > 2 && addr.indexOf('[') < 0;   // a bare IPv6 address
      var m = ADDRESS.exec(bare ? '[' + addr + ']' : addr);
      ok = !!m && (m[3] === undefined || (+m[3] > 0 && +m[3] < 65536));
      if (ok && m[1] !== undefined) {
        var pct = m[1].indexOf('%');
        var ip = pct < 0 ? m[1] : m[1].slice(0, pct);
        ok = isIPv6(ip) && (pct < 0 || ZONE.test(m[1].slice(pct + 1)));
      }
    }
    if (!ok) {
      throw fail('bad-address', 'invalid device address: give a host name, IPv4 or [IPv6%zone], ' +
        'with an optional :port, and no http://, user part, path, ? or #');
    }
    return addr;
  }

  // The key without surrounding whitespace. The error never quotes it.
  // Source: check_key (bin/tiinylib.py @ 8bb899e). The page adds the word "Bearer" itself, so a key
  // that starts with it was pasted from a header and is refused.
  function checkKey(key) {
    if (typeof key !== 'string') throw fail('bad-key', 'the key is missing; set it again');
    key = key.trim();
    if (!key || !/^[ -~]+$/.test(key)) {
      throw fail('bad-key', 'the key is empty or holds a control character or non-ASCII text; set it again');
    }
    if (/^bearer\s/i.test(key)) {
      throw fail('bad-key', 'the key starts with "Bearer"; give the key alone, the page adds the word itself');
    }
    return key;
  }

  g.address = { checkAddress: checkAddress, checkKey: checkKey };
})();
