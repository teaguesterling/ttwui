(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  function show(x) { return x === undefined || x === null ? '?' : x; }

  // Text from the device goes into a notice (source: printable). Every code point of the classes
  // Cc, Cf (bidi overrides, zero width, tag characters), Zl, Zp, Co and Cn goes.
  function printable(x) { return String(x).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}]/gu, ''); }

  // Source: ensure_service_model, Device.require_installed, Device._no_room_notice (bin/tiinylib.py @ 8bb899e).
  // `candidate` is the answer of GET /models/{id}/unload_candidate, or null when that call failed.
  // `instances` is the running instance list of GET /models/running (model_id, npu_usage).
  g.loadBeforeUse = function loadBeforeUse(o) {
    var model = o.model;     // matched as given; shown through printable()
    var shown = printable(model);
    if (o.running.indexOf(model) >= 0) return { action: 'none', notice: null };
    if (o.installed.indexOf(model) < 0) {
      return { action: 'refuse', notice: shown + ' is not installed on this device' };
    }
    var c = o.candidate;
    if (!c) {
      return { action: 'confirm-load',
        notice: 'the device did not say whether ' + shown + ' fits beside the loaded models' };
    }
    if (!c.unload_required) {
      return { action: 'confirm-load', notice: shown + ' fits beside the loaded models' };
    }
    var victim = (c.candidate && c.candidate.model_id) || 'another model';
    var share;
    (o.instances || []).forEach(function (inst) {
      if (inst && inst.model_id === victim) share = inst.npu_usage;
    });
    var need = c.target_model && c.target_model.npu_usage;
    return { action: 'confirm-load',
      notice: 'no room beside the loaded models: ' + shown + ' needs ' + printable(show(need)) +
        '% of the NPU, so the device will unload ' + printable(victim) + ' (' + printable(show(share)) + '%)' };
  };
})();
