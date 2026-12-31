(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  // Transport configuration (Task 15). The page has no mode and no probe.
  //   method  "direct": the page calls the device. "serve": the page calls ttwui-serve.
  //   base    address of the cross-origin method; "" is the page's own origin.
  //   queues  true when the method queues requests per device (serve does).
  // ttwui-serve answers /config.js with its own (method "serve"); any other server sends this file.
  ns.config = { transport: { method: 'direct', base: '', queues: false } };
})();
