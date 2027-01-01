(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  var LABEL = { ready: 'Ready', loading: 'Loading a model', locked: 'Locked', 'not reachable': 'Not reachable', 'key rejected': 'Key rejected' };

  // The state of one saved device, from GET /models/running (the 502 of a locked device is device-locked, UI design Errors).
  // Never throws: a failure is a state. running and npuFree feed the Best available rule.
  async function probe(session, backend) {
    var out = { id: backend.id, name: backend.name || backend.id, state: 'ready', reachable: true, locked: false, running: [], npuFree: null };
    try {
      var j = await ns.backends.device.deviceJson({ transport: session.transport, backend: { id: backend.id } }, 'mgmt', '/models/running', { timeoutMs: 8000 });
      var inst = j && j.instances && Array.isArray(j.instances.running) ? j.instances.running : null;
      out.running = j && Array.isArray(j.running) ? j.running.filter(function (m) { return typeof m === 'string'; }) : [];
      if (inst) {
        var used = 0;
        var known = true;
        inst.forEach(function (m) {
          if (m && m.status === 'loading') out.state = 'loading';
          if (m && typeof m.npu_usage === 'number') used += m.npu_usage; else known = false;
        });
        if (known) out.npuFree = Math.max(0, 1 - used);
      }
    } catch (e) {
      out.reachable = false;
      out.running = [];
      if (e && e.code === 'device-locked') { out.state = 'locked'; out.locked = true; out.reachable = true; }
      else if (e && e.code === 'key-rejected') out.state = 'key rejected';
      else out.state = 'not reachable';
    }
    return out;
  }

  async function states(session) {
    var list = await session.state.backends.list();
    return Promise.all(list.map(function (b) { return probe(session, b); }));
  }

  // The device the next request goes to: the pinned one as it is (a pinned device that is down shows its own error and the
  // request is not sent to another one), or the Best available rule over the probed states. null: no device can take it.
  async function target(session, model) {
    if (session.choice && session.choice !== 'best') return session.choice;
    var r = ns.rules.bestAvailable({ devices: await states(session), model: model || null });
    return r.device;
  }

  // ctx: {session, onClose()}. With one device the list does not show (layout): only the two buttons and Close.
  async function render(host, ctx) {
    var el = ns.ui.shell.el;
    var session = ctx.session;
    ns.ui.shell.clear(host);
    var list = await states(session);
    var kids = [el('h1', { text: 'Devices', css: { fontSize: '18px' } })];
    if (list.length > 1) {
      var fs = el('fieldset', { id: 'dev-list', css: { border: '0', padding: '0', margin: '0', display: 'flex', flexDirection: 'column' } }, [
        el('legend', { class: 'h', text: 'New threads and tools run on', css: { padding: '0', marginBottom: '4px' } }),
      ]);
      function row(id, title, note, disabled) {
        var input = el('input', { type: 'radio', name: 'dev', id: 'dev-' + id, value: id, css: { width: '20px', height: '20px', flex: 'none' } });
        if (session.choice === id || (!session.choice && id === 'best')) input.checked = true;
        if (disabled) input.disabled = true;
        input.addEventListener('change', function () { if (input.checked) session.choice = id; });
        var label = el('label', { class: 'row', 'data-device': id, css: { minHeight: '44px' } }, [input, el('span', {}, [el('b', { text: title }), el('span', { class: 'foot dev-state', text: note, css: { display: 'block' } })])]);
        fs.appendChild(label);
      }
      row('best', 'Best available', 'A device that has the model loaded. If none has it, the one with the most room.', false);
      list.forEach(function (d) { row(d.id, d.name, LABEL[d.state] || d.state, !d.reachable && !(session.choice === d.id)); });
      kids.push(fs);
    } else {
      kids.push(el('p', { class: 'foot', id: 'dev-single', text: list.length ? list[0].name + ': ' + (LABEL[list[0].state] || list[0].state) : 'No device is saved.' }));
    }
    kids.push(el('div', { class: 'row' }, [
      el('a', { class: 'btn', href: '#status', text: 'See status', css: { flex: '1' } }),
      el('a', { class: 'btn', href: '#settings', id: 'dev-manage', text: 'Manage devices', css: { flex: '1' } }),
    ]));
    var close = el('button', { class: 'btn q', id: 'dev-close', type: 'button', text: 'Close' });
    close.addEventListener('click', function () { if (ctx.onClose) ctx.onClose(); });
    kids.push(close);
    kids.forEach(function (k) { host.appendChild(k); });
    return list;
  }

  g.devicesMenu = { render: render, probe: probe, states: states, target: target };
})();
