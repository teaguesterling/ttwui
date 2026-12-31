(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.backends = ns.backends || {});

  // Server-sent events from a ReadableStream of bytes. Yields {event, data} for each block that ends in a
  // blank line. Lines end in CRLF, LF or CR. Comment lines are dropped, multi-line data is joined with
  // "\n", and a block cut off before its blank line is not yielded. It does not stop at [DONE]: the caller does.
  // An event with a name and no data is yielded too, so an `event: error` never vanishes.
  var MAX_LINE = 4 * 1024 * 1024;   // a line over this many characters is refused
  async function* readSse(body) {
    var reader = body.getReader();
    var decoder = new TextDecoder('utf-8');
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
    var pending = [];      // pieces of the line being read: text with no line end yet (never joined until the line ends)
    var pendingLen = 0;
    var skipLf = false;    // the last chunk ended in CR: an LF at the start of the next chunk belongs to it
    try {
      for (;;) {
        var chunk = await reader.read();
        if (chunk.done) { finished = true; return; }
        var rest = decoder.decode(chunk.value, { stream: true });
        if (skipLf && rest) {   // the first bytes after a CR: one LF belongs to it, and then the CR is settled
          if (rest.charAt(0) === '\n') rest = rest.slice(1);
          skipLf = false;
        }
        for (;;) {
          var m = /\r\n|\n|\r/.exec(rest);
          if (!m) {
            pending.push(rest);
            pendingLen += rest.length;
            if (pendingLen > MAX_LINE) throw Object.assign(new Error('a line of the stream is too long'), { code: 'line-too-long' });
            break;
          }
          var line = pending.length ? pending.join('') + rest.slice(0, m.index) : rest.slice(0, m.index);
          pending = [];
          pendingLen = 0;
          if (line.length > MAX_LINE) throw Object.assign(new Error('a line of the stream is too long'), { code: 'line-too-long' });
          if (m[0] === '\r' && m.index + 1 === rest.length) skipLf = true;   // a CR at the edge may be half of CRLF
          rest = rest.slice(m.index + m[0].length);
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
