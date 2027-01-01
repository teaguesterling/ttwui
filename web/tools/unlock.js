(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.tools = ns.tools || {});

  var ASKS = 10;          // data-state asks after the unlock call
  var WAIT_MS = 1000;

  function wait(ctx) { return typeof ctx.wait === 'function' ? ctx.wait(WAIT_MS) : new Promise(function (r) { setTimeout(r, WAIT_MS); }); }

  // Unlocks a locked device: sends the device's own saved key to the unlock route of that device, then asks the data
  // state until it says unlocked (source: ttt unlock; the data-state call is POST /connect with an empty key).
  // ctx: {transport, backend, keyOf()}. The transport sends to the address of ctx.backend only. The key is read here, goes
  // into this one body, and is in no result, message or log. The runner has asked ctx.confirm first (control tool): the
  // click on the unlock button is that confirmation.
  async function run(params, ctx) {
    var deviceJson = ns.backends.device.deviceJson;
    if (typeof ctx.keyOf !== 'function') throw Object.assign(new Error('no key for this device'), { code: 'key-rejected' });
    var key = await ctx.keyOf();
    await deviceJson(ctx, 'mgmt', '/account/unlock_with_auth_key', { method: 'POST', body: { auth_key: key }, timeoutMs: 15000 });
    key = null;
    var state = null;
    for (var i = 0; i < ASKS; i++) {
      var d = await deviceJson(ctx, 'mgmt', '/connect', { method: 'POST', body: { auth_key: '' }, timeoutMs: 15000 });
      state = d && typeof d.data_state === 'string' ? d.data_state : null;
      if (state === 'unlocked') return { dataState: state };
      if (i < ASKS - 1) await wait(ctx);
    }
    var who = ctx.backend && (ctx.backend.name || ctx.backend.id) || 'the device';
    throw Object.assign(new Error(who + ' did not report unlocked in time'), { code: 'device-locked' });
  }

  g.unlock = { run: run };
})();
