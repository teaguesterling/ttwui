(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  // Best available (UI design, "Open questions for the owner"; a ttwui rule, ttt has none). Among the devices that are
  // reachable and not locked: one that has the model loaded; if none has it, the one with the most room (npuFree).
  // A tie goes to the first in the saved order. A device that reports no room figure ranks after one that does.
  // input: {devices: {id, reachable, locked, running: string[], npuFree: number|null}[], model: string|null}
  g.bestAvailable = function bestAvailable(input) {
    var devices = (input && input.devices) || [];
    var model = input ? input.model : null;
    var usable = devices.filter(function (d) { return d.reachable && !d.locked; });
    if (!usable.length) return { device: null, why: 'no device is reachable and unlocked' };
    if (model) {
      var loaded = usable.filter(function (d) { return (d.running || []).indexOf(model) >= 0; });
      if (loaded.length) return { device: loaded[0].id, why: 'has ' + model + ' loaded' };
    }
    var pick = usable[0];
    usable.forEach(function (d) {
      var room = typeof d.npuFree === 'number' ? d.npuFree : -1;
      var have = typeof pick.npuFree === 'number' ? pick.npuFree : -1;
      if (room > have) pick = d;   // strictly more: a tie keeps the earlier device
    });
    return { device: pick.id, why: typeof pick.npuFree === 'number' ? 'has the most room' : 'first saved' };
  };
})();
