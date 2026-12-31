(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.tools = ns.tools || {});

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // The message names the param and never holds its value (the value can be a key or a prompt).
  function badParam(name, why) {
    var e = new Error('parameter "' + name + '" ' + why);
    e.code = 'bad-param';
    e.param = name;
    return e;
  }
  function isNil(v) { return v === undefined || v === null; }

  function coerce(p, v) {
    var type = p.type || 'str';
    if (type === 'int') {
      if (typeof v === 'string' && /^\s*-?[0-9]+\s*$/.test(v)) v = parseInt(v, 10);
      if (typeof v !== 'number' || !Number.isInteger(v)) throw badParam(p.name, 'must be a whole number');
    } else if (type === 'float') {
      if (typeof v === 'string' && v.trim() !== '') v = Number(v);
      if (typeof v !== 'number' || !isFinite(v)) throw badParam(p.name, 'must be a number');
    } else if (type === 'bool') {
      if (typeof v === 'string') {
        var s = v.trim().toLowerCase();
        if (s === 'true' || s === '1' || s === 'yes') v = true;
        else if (s === 'false' || s === '0' || s === 'no') v = false;
      }
      if (typeof v !== 'boolean') throw badParam(p.name, 'must be true or false');
    } else if (type === 'list') {
      if (!Array.isArray(v)) throw badParam(p.name, 'must be a list');
    } else if (type === 'bytes') {
      if (!(v instanceof ArrayBuffer) && !ArrayBuffer.isView(v)) throw badParam(p.name, 'must be bytes');
    } else if (typeof v !== 'string') {
      throw badParam(p.name, 'must be text');
    }
    if (type === 'int' || type === 'float') {
      if (typeof p.min === 'number' && v < p.min) throw badParam(p.name, 'is below the minimum ' + p.min);
      if (typeof p.max === 'number' && v > p.max) throw badParam(p.name, 'is above the maximum ' + p.max);
    }
    if (Array.isArray(p.choices) && p.choices.indexOf(v) < 0) {
      throw badParam(p.name, 'must be one of ' + p.choices.join(', '));
    }
    return v;
  }

  // Applies defaults, coerces int/float/bool from strings, checks required, min, max and choices.
  // Only the params the record declares come out; any other key of `raw` is dropped.
  function normalizeParams(record, raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var out = {};
    (record.params || []).forEach(function (p) {
      var v = has(raw, p.name) ? raw[p.name] : undefined;
      if (isNil(v)) v = has(p, 'default') ? p.default : null;
      if (isNil(v) || (v === '' && (p.type || 'str') === 'str')) {
        if (p.required) throw badParam(p.name, 'is required');
        out[p.name] = isNil(v) ? null : v;
        return;
      }
      out[p.name] = coerce(p, v);
    });
    return out;
  }

  // 'tools/stream-chat.js' -> 'streamChat'
  function toolName(module) {
    var file = String(module).split('/').pop().replace(/\.js$/, '');
    return file.replace(/-([a-z0-9])/g, function (_, c) { return c.toUpperCase(); });
  }

  function noTool(what) {
    var e = new Error('no tool: ' + what);
    e.code = 'no-tool';
    return e;
  }

  // Normalizes, asks ctx.confirm first for a control tool, then calls record.run.function(params, ctx) on the
  // tool object found in ctx.tools. A stream tool's async iterable is returned as it is.
  async function runTool(record, raw, ctx) {
    var params = normalizeParams(record, raw);
    if (ns.tools.schema.effectOf(record) === 'control') {
      var yes = typeof ctx.confirm === 'function' ? await ctx.confirm('Run "' + record.title + '"?') : false;
      if (!yes) {
        var e = new Error('declined');
        e.code = 'declined';
        throw e;
      }
    }
    var run = record.run || {};
    var tools = ctx.tools || ns.tools;
    var name = toolName(run.module);
    var tool = has(tools, name) ? tools[name] : undefined;
    if (!tool || typeof run.function !== 'string' || !has(tool, run.function) || typeof tool[run.function] !== 'function') {
      throw noTool(String(run.module) + ' ' + String(run.function));
    }
    return tool[run.function](params, ctx);
  }

  g.runner = { normalizeParams: normalizeParams, runTool: runTool };
})();
