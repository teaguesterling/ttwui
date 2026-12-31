(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.tools = ns.tools || {});

  var TYPES = ['str', 'int', 'float', 'bool', 'bytes', 'list'];
  var EFFECTS = ['read', 'infer', 'control'];
  var BASES = ['v1', 'mgmt'];
  var STREAMS = ['none', 'sse'];
  var NEEDS = ['model-routes', 'system-routes'];

  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function isStr(x) { return typeof x === 'string' && x.length > 0; }

  // Design 6.4. Returns error messages; empty when the record is valid.
  function validateRecord(rec) {
    var errs = [];
    if (!isObj(rec)) return ['record is not an object'];
    if (!isStr(rec.name)) errs.push('name is required');
    if (!isStr(rec.title)) errs.push('title is required');
    if (!Array.isArray(rec.params)) {
      errs.push('params must be a list');
    } else {
      rec.params.forEach(function (p, i) {
        var at = 'params[' + i + ']';
        if (!isObj(p)) { errs.push(at + ' is not an object'); return; }
        if (!isStr(p.name)) errs.push(at + '.name is required');
        if (Array.isArray(p.choices)) return;
        if (TYPES.indexOf(p.type) < 0) errs.push(at + '.type must be one of ' + TYPES.join(', ') + ' or choices');
      });
    }
    if (!isObj(rec.run)) {
      errs.push('run.module and run.function are required');
    } else {
      if (!isStr(rec.run.module)) errs.push('run.module is required');
      if (!isStr(rec.run.function)) errs.push('run.function is required');
    }
    if (!Array.isArray(rec.calls)) {
      errs.push('calls must be a list');
    } else {
      rec.calls.forEach(function (c, i) {
        var at = 'calls[' + i + ']';
        if (!isObj(c)) { errs.push(at + ' is not an object'); return; }
        if (!isStr(c.method)) errs.push(at + '.method is required');
        if (BASES.indexOf(c.base) < 0) errs.push(at + '.base must be v1 or mgmt');
        if (!isStr(c.path)) errs.push(at + '.path is required');
      });
    }
    if (EFFECTS.indexOf(rec.effect) < 0) errs.push('effect must be one of ' + EFFECTS.join(', '));
    if (STREAMS.indexOf(rec.stream) < 0) errs.push('stream must be none or sse');
    if (NEEDS.indexOf(rec.needs) < 0) errs.push('needs must be model-routes or system-routes');
    if (!Array.isArray(rec.backends) || !rec.backends.length) errs.push('backends must be a non-empty list');
    return errs;
  }

  // Design 6.4: the page treats an unknown or missing effect as control.
  function effectOf(rec) {
    var e = rec && rec.effect;
    return EFFECTS.indexOf(e) >= 0 ? e : 'control';
  }

  g.schema = { validateRecord: validateRecord, effectOf: effectOf };
})();
