(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  // The thread list of the side panel (layout Main.html): one item for each stored thread, newest first.
  // New, rename and delete are store calls only: none of them sends a request to a device (plan, lead default for gap 1).
  // Every text (a thread's name comes from a prompt) goes in through textContent.

  function lastTime(t) {
    var r = t.records && t.records.length ? t.records[t.records.length - 1] : null;
    return r && r.time ? String(r.time) : '';
  }

  async function list(session) {
    var all = await session.state.threads.list();
    return all.sort(function (a, b) { return lastTime(b) < lastTime(a) ? -1 : (lastTime(b) > lastTime(a) ? 1 : 0); });
  }

  // host: the element for the items. ctx: {session, currentId, onOpen(id)}.
  async function render(host, ctx) {
    var el = ns.ui.shell.el;
    var threads = await list(ctx.session);
    ns.ui.shell.clear(host);
    if (!threads.length) host.appendChild(el('p', { class: 'foot', id: 'thread-none', text: 'No threads yet.' }));
    threads.forEach(function (t) {
      var n = (t.records || []).length;
      var a = el('a', { class: 'item' + (t.id === ctx.currentId ? ' on' : ''), href: '#chat', 'data-thread': t.id, css: { minHeight: '44px' } }, [
        el('span', {}, [el('b', { text: t.name || 'New thread' }), el('span', { class: 'foot', text: n + (n === 1 ? ' item' : ' items'), css: { display: 'block' } })]),
      ]);
      a.addEventListener('click', function (ev) { ev.preventDefault(); ctx.onOpen(t.id); });
      host.appendChild(a);
    });
    return threads;
  }

  async function rename(session, id, name) {
    var stored = await session.state.threads.get(id);
    if (!stored) return false;
    var clean = ns.rules.printable(String(name)).trim().slice(0, 80);
    if (!clean) return false;
    await session.state.threads.put(id, Object.assign({}, stored, { name: clean }));
    return true;
  }

  async function remove(session, id) { await session.state.threads.remove(id); }

  g.threadList = { render: render, list: list, rename: rename, remove: remove };
})();
