(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.backends = ns.backends || {});

  // Server-sent events from a ReadableStream of bytes. Yields {event, data} for each block that ends in a
  // blank line. Lines end in CRLF, LF or CR. Comment lines are dropped, multi-line data is joined with
  // "\n", and a block cut off before its blank line is not yielded. It does not stop at [DONE]: the caller does.
  // An event with a name and no data is yielded too, so an `event: error` never vanishes.
  async function* readSse(body) {
    var reader = body.getReader();
    var decoder = new TextDecoder('utf-8');
    var buf = '';
    var event = '';
    var data = [];
    var finished = false;
    function take() {      // one complete event, or null
      if (!data.length && !event) return null;
      var out = { event: event || 'message', data: data.join('\n') };
      event = '';
      data = [];
      return out;
    }
    try {
      for (;;) {
        var chunk = await reader.read();
        if (chunk.done) { finished = true; return; }
        buf += decoder.decode(chunk.value, { stream: true });
        for (;;) {
          var m = /\r\n|\n|\r/.exec(buf);
          if (!m) break;
          if (m[0] === '\r' && m.index + 1 === buf.length) break;   // a CR at the edge may be half of CRLF
          var line = buf.slice(0, m.index);
          buf = buf.slice(m.index + m[0].length);
          if (line === '') {
            var ev = take();
            if (ev) yield ev;
          } else if (line.charAt(0) !== ':') {
            var colon = line.indexOf(':');
            var field = colon < 0 ? line : line.slice(0, colon);
            var value = colon < 0 ? '' : line.slice(colon + 1);
            if (value.charAt(0) === ' ') value = value.slice(1);
            if (field === 'data') data.push(value);
            else if (field === 'event') event = value;
          }
        }
      }
    } finally {
      if (!finished) { try { await reader.cancel(); } catch (e) { /* already closed */ } }
    }
  }

  g.sse = { readSse: readSse };
})();
