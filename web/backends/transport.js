(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.backends = ns.backends || {});

  var PREFIX = { v1: '/v1', mgmt: '/api/v1' };
  var OWN_HEADERS = ['authorization', 'x-ttwui-target', 'x-ttwui-device-auth'];   // set here, never taken from a caller
  var DEFAULT_TIMEOUT_MS = 60000;

  function fail(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // A request path is "/" and segments: no scheme, host, "//", "@", "\\", "?", "#", space or control character,
  // no encoded backslash (%5c) or NUL (%00), and no "." or ".." segment. A segment is cut at "/" and at %2f, and
  // %2e counts as ".", because fetch decodes it. A %2f inside a name stays: a model id is sent as Qwen%2FQwen3.
  function checkPath(path) {
    var ok = typeof path === 'string' && path.charAt(0) === '/' && path.indexOf('//') < 0 &&
      !/[@\\?#\s\u0000-\u001f\u007f]/.test(path) && !/%(5c|00)/i.test(path) &&
      !path.split(/\/|%2f/i).some(function (seg) { var d = seg.replace(/%2e/gi, '.'); return d === '.' || d === '..'; });
    if (!ok) throw fail('bad-path', 'a request path must start with "/" and hold no scheme, host, "//", "@", "\\", "?", "#", "." or ".." segment, or encoded "\\" or NUL');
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
  // The same answer, with a body that tells when it has ended. An answer with an error status keeps no slot.
  function holdUntilBodyEnds(res, sig) {
    if (!res.ok || !res.body) return { res: res, done: Promise.resolve() };
    var finish;
    var done = new Promise(function (resolve) { finish = resolve; });
    if (sig) sig.addEventListener('abort', finish, { once: true });
    var reader = res.body.getReader();
    var body = new ReadableStream({
      async pull(ctl) {
        try {
          var r = await reader.read();
          if (r.done) { finish(); ctl.close(); } else ctl.enqueue(r.value);
        } catch (e) { finish(); ctl.error(e); }
      },
      cancel(reason) { finish(); return reader.cancel(reason); },
    });
    return { res: new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers }), done: done };
  }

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
      if (cfg.method === 'serve') {
        // Authorization may hold the page password, so the key has its own header; ttwui-serve sets Authorization from it.
        headers['X-Ttwui-Device-Auth'] = 'Bearer ' + key;
        url = cfg.base + '/proxy/' + encodeURIComponent(id) + tail;
        headers['X-Ttwui-Target'] = target;
      } else {
        headers.Authorization = 'Bearer ' + key;
        url = b.scheme + '://' + urlHost(address) + tail;
      }
      var body = req.body;
      if (body !== undefined && body !== null && typeof body === 'object' && !(body instanceof ArrayBuffer) && !ArrayBuffer.isView(body)) {
        body = JSON.stringify(body);
        if (!Object.keys(headers).some(function (n) { return n.toLowerCase() === 'content-type'; })) headers['Content-Type'] = 'application/json';
      }
      // A redirect would send the key (header or body) on to the address it names. A refused redirect reads as unreachable.
      var init = { method: req.method, headers: headers, redirect: 'error' };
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
      // The slot is held until the body of the answer ends, is cancelled or fails: a stream is one inference.
      queue = queue || ns.rules.oneAtATime();
      var answer;
      var gotAnswer = new Promise(function (resolve, reject) { answer = { resolve: resolve, reject: reject }; });
      var finished = queue.run(b.scheme + '://' + address, async function () {
        var held;
        try { held = holdUntilBodyEnds(await exec(), sig); } catch (e) { answer.reject(e); return; }
        answer.resolve(held.res);
        await held.done;
      });
      finished.catch(function () {});
      var turn = gotAnswer;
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
