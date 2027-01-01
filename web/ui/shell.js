(function () {
  'use strict';
  var ns = (globalThis.ttwui = globalThis.ttwui || {});
  var g = (ns.ui = ns.ui || {});

  var AREAS = [['chat', 'Chat'], ['tools', 'Tools'], ['status', 'Status'], ['manage', 'Manage']];

  // One way to make a node: text goes in with textContent, never as markup. css is set through the style object
  // (allowed under style-src 'self'; an inline style attribute is not).
  function el(tag, props, kids) {
    var e = globalThis.document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (k === 'text') e.textContent = v;
      else if (k === 'css') Object.assign(e.style, v);
      else if (k === 'class') e.className = v;
      else if (k === 'on') Object.keys(v).forEach(function (ev) { e.addEventListener(ev, v[ev]); });
      else e.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? globalThis.document.createTextNode(c) : c); });
    return e;
  }
  // [hidden] loses to a class that sets display (.note is flex), so the style goes too.
  function setHidden(node, hidden) { node.hidden = hidden; node.style.display = hidden ? 'none' : ''; }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function topBar(opts) {
    opts = opts || {};
    var kids = [el('span', { class: 'brand', text: 'ttwui' })];
    if (opts.areas) {
      kids.push(el('nav', { class: 'modes', 'aria-label': 'Areas' }, AREAS.map(function (a) {
        return el('a', { class: 'mode' + (opts.area === a[0] ? ' on' : ''), href: '#' + a[0], 'data-area': a[0], text: a[1] });
      })));
    }
    kids.push(el('span', { css: { flexGrow: '1' } }));
    if (opts.areas) {
      var dev = el('button', { class: 'btn q', id: 'top-devices', type: 'button', text: 'Devices', 'aria-label': 'Devices' });
      if (opts.onDevices) dev.addEventListener('click', opts.onDevices);
      kids.push(dev);
      kids.push(el('a', { class: 'btn q' + (opts.area === 'settings' ? ' on' : ''), id: 'top-settings', href: '#settings', text: 'Settings', 'aria-label': 'Settings' }));
    }
    if (opts.tag) kids.push(el('span', { class: 'tag', text: opts.tag }));
    return el('div', { class: 'top' }, kids);
  }

  // The signed-in shell: top bar with four areas. An area that is not built shows "Not built yet."
  function render(root, ctx) {
    ctx = ctx || {};
    var area = ctx.area || 'chat';
    clear(root);
    root.appendChild(topBar({ areas: true, area: area, onDevices: ctx.onDevices }));
    var main = el('main', { id: 'area', css: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' } });
    if (area === 'settings') {
      // the view is drawn into main by the caller
    } else if (area === 'chat') {
      main.appendChild(el('h1', { text: 'New thread', css: { fontSize: '20px' } }));
      main.appendChild(el('p', { id: 'thread', class: 'mute', text: 'No messages yet.' }));
    } else {
      main.appendChild(el('p', { id: 'not-built', text: 'Not built yet.' }));
    }
    root.appendChild(main);
    return main;
  }

  g.shell = { el: el, setHidden: setHidden, clear: clear, topBar: topBar, render: render };
})();
