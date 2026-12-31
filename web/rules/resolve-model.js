(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.rules = ns.rules || {});

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  // A role name, with SAME_AS applied: instruct is fast, speech is asr (Device.roles).
  function canonical(roles, name) {
    return has(roles.SAME_AS, name) ? roles.SAME_AS[name] : name;
  }

  function isRole(roles, name) {
    return has(roles.ROLES, canonical(roles, name));
  }

  // The models a role can mean, best first. chatFirst leads for the chat roles only.
  function candidates(roles, name, chatFirst) {
    var role = canonical(roles, name);
    var lead = chatFirst && roles.CHAT_ROLES.indexOf(role) >= 0 ? [chatFirst] : [];
    return lead.concat(roles.ROLES[role]);
  }

  // Source: Device.resolve_model, Device.pick (bin/tiinylib.py @ 8bb899e).
  g.resolveModel = function resolveModel(name, installed, opts) {
    opts = opts || {};
    var aliases = opts.aliases || {};
    if (has(aliases, name) && aliases[name]) return aliases[name];
    var roles = ns.data.roles;
    if (!isRole(roles, name)) return name;
    var list = candidates(roles, name, opts.chatFirst);
    for (var i = 0; i < list.length; i++) {
      if (installed.indexOf(list[i]) >= 0) return list[i];
    }
    var err = new Error('no ' + name + ' model on ' + (opts.label || 'this device') + ': ' + list[0] +
      ' is not installed, nor any other');
    err.code = 'not-installed';
    throw err;
  };
})();
