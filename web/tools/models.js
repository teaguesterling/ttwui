(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.tools = ns.tools || {});

  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

  // A model id is the device's text: it is shown in the footer and in messages. Control and bidi characters are removed at the source.
  function clean(id) { return ns.rules.answerText(id); }

  // Catalog entries of GET /api/v1/models/: a list, or {data|models: [...]} (source: Device.installed).
  function catalogEntries(d) {
    var list = Array.isArray(d) ? d : (isObj(d) ? (Array.isArray(d.data) ? d.data : (Array.isArray(d.models) ? d.models : [])) : []);
    return list.filter(function (m) { return isObj(m) && (m.model_id || m.fullname); });
  }

  // TTt docs/device-api.md 5b: supported, toggleable, enabled_by_default. null when the entry has none.
  function thinkingOf(entry) {
    var t = entry && entry.thinking;
    if (!isObj(t)) return null;
    return { supported: t.supported === true, toggleable: t.toggleable === true, enabledByDefault: t.enabled_by_default === true };
  }

  // Joins GET /v1/models, GET /api/v1/models/ and GET /api/v1/models/running into the model list and the role list.
  async function run(params, ctx) {
    var deviceJson = ns.backends.device.deviceJson;
    var rules = ctx.rules || ns.rules;
    var got = await Promise.all([
      deviceJson(ctx, 'v1', '/models'),
      deviceJson(ctx, 'mgmt', '/models/'),
      deviceJson(ctx, 'mgmt', '/models/running'),
    ]);
    var openai = got[0], catalog = got[1], running = got[2];

    var ranIds = {};
    var npu = {};
    if (isObj(running)) {
      (Array.isArray(running.running) ? running.running : []).forEach(function (id) { if (typeof id === 'string') ranIds[clean(id)] = true; });
      var inst = isObj(running.instances) && Array.isArray(running.instances.running) ? running.instances.running : [];
      inst.forEach(function (m) {
        if (isObj(m) && typeof m.model_id === 'string') {
          ranIds[clean(m.model_id)] = true;
          if (typeof m.npu_usage === 'number') npu[clean(m.model_id)] = m.npu_usage;
        }
      });
    }

    var order = [];
    var byId = Object.create(null);
    catalogEntries(catalog).forEach(function (m) {
      var id = clean(m.model_id || m.fullname);
      if (byId[id]) return;
      byId[id] = { entry: m, installed: m.installed !== false };
      order.push(id);
    });
    (isObj(openai) && Array.isArray(openai.data) ? openai.data : []).forEach(function (m) {
      var oid = isObj(m) && typeof m.id === 'string' ? clean(m.id) : '';
      if (oid && !byId[oid]) {
        byId[oid] = { entry: null, installed: true };
        order.push(oid);
      }
    });

    var installedIds = order.filter(function (id) { return byId[id].installed; });
    var listed = ns.data && ns.data.roles ? ns.data.roles.LISTED_ROLES : [];
    var roles = listed.map(function (role) {
      var model = null;
      try {   // never throws: a role with no model is null
        var m = rules.resolveModel(role, installedIds, { aliases: ctx.roles || {}, label: ctx.backend && ctx.backend.id });
        if (installedIds.indexOf(m) >= 0) model = m;
      } catch (e) { /* not installed */ }
      return { role: role, model: model };
    });

    var items = order.map(function (id) {
      return {
        id: id,
        installed: byId[id].installed,
        running: ranIds[id] === true,
        npuUsage: Object.prototype.hasOwnProperty.call(npu, id) ? npu[id] : null,
        roles: roles.filter(function (r) { return r.model === id; }).map(function (r) { return r.role; }),
        thinking: thinkingOf(byId[id].entry),
      };
    });
    return { items: items, roles: roles };
  }

  g.models = { run: run };
})();
