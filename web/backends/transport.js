(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.backends = ns.backends || {});

  var PREFIX = { v1: '/v1', mgmt: '/api/v1' };
  var OWN_HEADERS = ['authorization', 'x-ttwui-target'];   // set here, never taken from a caller
  var DEFAULT_TIMEOUT_MS = 60000;

  function fail(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // A request path is "/" and segments: no scheme, host, "//", "@", "\", "?", "#", "..", space or control character.
  function checkPath(path) {
    var ok = typeof path === 'string' && path.charAt(0) === '/' && path.indexOf('//') < 0 &&
      !/[@\\?#\s\u0000-\u001f\u007f]/.test(path) && path.split('/').indexOf('..') < 0;
    if (!ok) throw fail('bad-path', 'a request path must start with "/" and hold no scheme, host, "//", "@", "\\", "?", "#" or ".."');
    return path;
  }

  // A bare IPv6 address needs brackets in a URL.
  function bracketed(addr) {
    return addr.split(':').length > 2 && addr.charAt(0) !== '[' ? '[' + addr + ']' : addr;
  }
  // In a URL a zone "%" is written %25 (source: url_host, bin/tiinylib.py @ 8bb899e).
  function urlHost(addr) {
    return bracketed(addr).replace(/%(?!25)/g, '%25');
  }

  function checkConfig(c) {
    c = c || {};
    if (c.method !== 'direct' && c.method !== 'serve') throw fail('bad-config', 'transport method must be "direct" or "serve"');
    var base = c.base === undefined ? '' : c.base;
    if (typeof base !== 'string' || (base !== '' && !/^https?:\/\/[^\/?#@\s\\]+$/.test(base))) {
      throw fail('bad-config', 'transport base must be empty or scheme://host[:port] with no path, query or user part');
    }
    return { method: c.method, base: base, queues: !!c.queues };
  }

  // makeTransport({config?, getBackend, fetchFn?, queue?}) -> {send(backend, req)}.
  // The one place that builds a URL for a device. Scheme, address and key come only from getBackend(id).
  function makeTransport(opts) {
    var cfg = checkConfig(opts.config || ns.config.transport);
    var getBackend = opts.getBackend;
    var fetchFn = opts.fetchFn || function () { return globalThis.fetch.apply(globalThis, arguments); };
    var queue = opts.queue;

    async function send(backend, req) {
      var id = backend && backend.id;
      var b = typeof id === 'string' ? await getBackend(id) : undefined;
      if (!b || b.id !== id) throw fail('unknown-backend', 'no such backend');
      if (b.scheme !== 'http' && b.scheme !== 'https') throw fail('bad-address', 'the backend scheme must be http or https');
      var address = ns.backends.address.checkAddress(b.address);
      var key = ns.backends.address.checkKey(b.key);
      if (!req || !has(PREFIX, req.base)) throw fail('bad-path', 'base must be v1 or mgmt');
      var tail = PREFIX[req.base] + checkPath(req.path);

      var target = b.scheme + '://' + bracketed(address);
      var url;
      var headers = {};
      var callerHeaders = req.headers && typeof req.headers === 'object' ? req.headers : {};
      Object.keys(callerHeaders).forEach(function (name) {
        if (OWN_HEADERS.indexOf(name.toLowerCase()) < 0 && typeof callerHeaders[name] === 'string') headers[name] = callerHeaders[name];
      });
      headers.Authorization = 'Bearer ' + key;
      if (cfg.method === 'serve') {
        url = cfg.base + '/proxy/' + encodeURIComponent(id) + tail;
        headers['X-Ttwui-Target'] = target;
      } else {
        url = b.scheme + '://' + urlHost(address) + tail;
      }
      var body = req.body;
      if (body !== undefined && body !== null && typeof body === 'object' && !(body instanceof ArrayBuffer) && !ArrayBuffer.isView(body)) {
        body = JSON.stringify(body);
        if (!Object.keys(headers).some(function (n) { return n.toLowerCase() === 'content-type'; })) headers['Content-Type'] = 'application/json';
      }
      var init = { method: req.method, headers: headers };
      if (body !== undefined && body !== null) init.body = body;

      var sig = req.signal;
      var timeoutMs = req.timeoutMs || DEFAULT_TIMEOUT_MS;

      // The timeout covers the wait for the device's answer. A caller who wants to end a stream uses its signal.
      async function exec() {
        if (sig && sig.aborted) throw fail('aborted', 'request aborted');
        var ac = new AbortController();
        var timedOut = false;
        var aborted = false;
        if (sig) sig.addEventListener('abort', function () { aborted = true; ac.abort(); }, { once: true });
        var timer = setTimeout(function () { timedOut = true; ac.abort(); }, timeoutMs);
        try {
          init.signal = ac.signal;
          return await fetchFn(url, init);
        } catch (e) {
          if (timedOut) throw fail('timeout', 'the device did not answer in time');
          if (aborted) throw fail('aborted', 'request aborted');
          throw fail('unreachable', 'the device could not be reached');   // the fetch error can hold the URL: not passed on
        } finally {
          clearTimeout(timer);
        }
      }

      // Source: Device.lock. One inference at a time for a device, unless the method queues for us.
      if (!(req.infer && !cfg.queues)) return exec();
      queue = queue || ns.rules.oneAtATime();
      var turn = queue.run(b.scheme + '://' + address, exec);
      if (!sig) return turn;
      return Promise.race([turn, new Promise(function (_, reject) {
        if (sig.aborted) reject(fail('aborted', 'request aborted'));
        else sig.addEventListener('abort', function () { reject(fail('aborted', 'request aborted')); }, { once: true });
      })]);
    }

    return { send: send };
  }

  g.transport = { makeTransport: makeTransport };
})();
