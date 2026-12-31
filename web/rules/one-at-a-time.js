(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  // Source: Device.lock (bin/tiinylib.py @ 8bb899e): concurrent inference wedges the device.
  // Calls with one key run one at a time, in arrival order. Different keys run in parallel.
  function makeQueue() {
    var tails = Object.create(null);   // key -> { tail: Promise that never rejects, n: calls not yet finished }
    function run(key, fn, opts) {
      var slot = tails[key];
      if (slot && slot.n > 0 && opts && opts.onWait) opts.onWait();
      if (!slot) slot = tails[key] = { tail: Promise.resolve(), n: 0 };
      slot.n++;
      var result = slot.tail.then(function () { return fn(); });
      slot.tail = result.then(finish, finish);
      function finish() {
        slot.n--;
        if (slot.n === 0 && tails[key] === slot) delete tails[key];
      }
      return result;
    }
    return { run: run };
  }

  g.oneAtATime = makeQueue;
})();
