"""Task 26 (UI design, Build constraints): on every screen of version one, at 390 px and at desktop width, in both browsers.

1. Every button, link and input has a hit area of 44 px or more.
2. Keyboard focus shows on each of them (an outline or a ring that is not the unfocused look).
3. Every icon-only button has an accessible name and a title.

The measures are Playwright's own calls (bounding boxes, computed style). Nothing is downloaded.
"""

import time

import pytest

from tests.page.conftest import PASSPHRASE, Session, add_saved_devices, force

WIDTHS = {"phone": {"width": 390, "height": 844}, "desktop": {"width": 1280, "height": 800}}

# Runs in the page. `scope` is a selector of the screen (the whole body when empty). Returns three lists of problems.
MEASURE = """(scope) => {
  const root = scope ? document.querySelector(scope) : document.body;
  const out = {small: [], noring: [], noname: [], count: 0};
  if (!root) return {missing: true};
  // A closed <details> hides its fields (the Limits section of the Options sheet). Open them all so that they are measured.
  root.querySelectorAll('details').forEach((d) => { d.open = true; });
  const sel = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])';
  const shown = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[hidden]'); };
  const label = (e) => e.id ? (document.querySelector('label[for="' + e.id + '"]') || e.closest('label')) : e.closest('label');
  const name = (e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.getAttribute('aria-label') ? '[' + e.getAttribute('aria-label') + ']' : '') + (e.className ? '.' + String(e.className).split(' ').join('.') : '') + ((e.textContent || '').trim() ? '(' + e.textContent.trim().slice(0, 20) + ')' : ''));
  const ring = (e) => { const c = getComputedStyle(e);
    return {o: c.outlineStyle + '|' + c.outlineWidth + '|' + c.outlineColor, s: c.boxShadow, b: c.borderTopColor + c.borderBottomColor, bg: c.backgroundColor, oo: c.outlineOffset}; };
  const visibleRing = (a, b) => {
    const outline = b.o.split('|'); const has = outline[0] !== 'none' && parseFloat(outline[1]) > 0 && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(outline[2]);
    const changed = (b.s !== 'none' && b.s !== a.s) || (b.b !== a.b) || (b.o !== a.o && has);
    return has || changed; };
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // a clicked button keeps its focus, and shows no ring yet
  const els = Array.from(root.querySelectorAll(sel)).filter(shown);
  out.count = els.length;
  for (const e of els) {
    // 1. hit area: the element, or for a checkbox, a radio or a file input, the label that holds it
    const kind = (e.getAttribute('type') || '').toLowerCase();
    let r = e.getBoundingClientRect();
    if (e.tagName === 'INPUT' && ['checkbox', 'radio'].includes(kind)) { const l = label(e); if (l) { const lr = l.getBoundingClientRect(); if (lr.width * lr.height > r.width * r.height) r = lr; } }
    if (r.height < 43.5 || r.width < 43.5) out.small.push(name(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    // 2. focus ring: focus by keyboard so :focus-visible applies
    const before = ring(e);
    e.focus({focusVisible: true});
    const lbl = label(e);
    const after = ring(e);
    let ok = e.disabled || (document.activeElement === e && visibleRing(before, after));   // a disabled control takes no focus
    if (!ok && lbl && document.activeElement === e) { /* a ring drawn on the wrapper */ const w = ring(lbl); ok = w.o.split('|')[0] !== 'none'; }
    if (!ok) out.noring.push(name(e));
    e.blur();
    // 3. an icon-only button has a name and a title
    if (e.tagName === 'BUTTON' || e.getAttribute('role') === 'button') {
      const text = (e.textContent || '').replace(/\\s+/g, '');
      if (!text) { const n = (e.getAttribute('aria-label') || '').trim(); const t = (e.getAttribute('title') || '').trim();
        if (!n || !t) out.noname.push(name(e) + ' name=' + JSON.stringify(n) + ' title=' + JSON.stringify(t)); }
    }
  }
  return out;
}"""

_DEFAULT_KEYS = ("small", "noring", "noname")


def _check(session, screen, scope=""):
    got = session.page.evaluate(MEASURE, scope)
    assert not got.get("missing"), "%s: no element %r" % (screen, scope)
    assert got["count"] > 0, "%s: no control found to measure" % screen
    return {screen: {k: got[k] for k in _DEFAULT_KEYS if got[k]}} if any(got[k] for k in _DEFAULT_KEYS) else {}


def _wait(p, selector, timeout=30000):
    p.wait_for_selector(selector, timeout=timeout)


def _settle(p, timeout=10):
    """Layout has settled when no CSS animation or transition runs, twice in a row: a state wait, not a fixed 500 ms."""
    deadline = time.monotonic() + timeout
    quiet = 0
    while quiet < 2:
        assert time.monotonic() < deadline, "animations still running after %s s" % timeout
        quiet = quiet + 1 if p.evaluate("() => document.getAnimations().length") == 0 else 0
        p.wait_for_timeout(50)


@pytest.fixture(params=list(WIDTHS), ids=list(WIDTHS))
def sized(request, combo, browsers, stub):
    name, origin, url = combo
    s = Session(browsers(name), name, origin, url, stub, viewport=WIDTHS[request.param])
    yield s
    s.close()


def test_every_screen_meets_the_hit_area_focus_and_name_rules(sized):
    s = sized
    p = s.page
    problems = {}
    seen = []

    def check(screen, scope=""):
        seen.append(screen)
        problems.update(_check(s, screen, scope))

    s.goto()
    _wait(p, "#fr-save")
    check("First run")
    s.first_run()
    _wait(p, "#thread")
    p.reload()
    _wait(p, "#un-pass")
    check("Unlock")
    p.click("#un-erase")
    _wait(p, "#un-erase-yes")
    check("Unlock (erase confirm)", "#un-confirm")
    p.fill("#un-pass", PASSPHRASE)
    p.click("#un-go")
    _wait(p, "#thread")
    _settle(p)
    check("Chat thread")
    p.click("#chat-options")
    _wait(p, "#opt-model")
    check("Options sheet", "#options-sheet")
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)
    p.click("#top-devices")
    _wait(p, "#dev-close")
    check("Devices menu", "#devices-sheet")
    p.click("#top-devices")
    # Errors: message 10 (a locked device, with its Unlock button) and message 1 (a device that cannot be reached)
    s.stub.locked = True
    p.fill("#chat-input", "are you there")
    p.click("#chat-send")
    _wait(p, '.rec [data-error="10"]')
    check("Errors (locked device)", '.rec [data-error="10"]')
    s.stub.locked = False
    # message 4: an answer cut at the limit, with its Continue button
    p.click("#chat-options")
    _wait(p, "#opt-model")
    p.select_option("#opt-model", label="cut/model, not loaded")
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)
    p.fill("#chat-input", "long")
    p.click("#chat-send")
    _wait(p, '.rec [data-error="4"]')
    check("Errors (cut answer)", '.rec [data-error="4"]')
    p.evaluate("() => { location.hash = '#settings'; }")
    _wait(p, "#set-lock-now")
    _settle(p)
    check("Settings", "#area")
    # the forms that open from Settings: the passphrase change, a device's Change and its Remove
    p.click("#set-pass-open")
    _wait(p, "#cp-go")
    check("Settings (passphrase change)", "#cp-form")
    p.click("#set-devices .dev-change")
    _wait(p, "#dc-save")
    check("Settings (change a device)", "#set-devices")
    p.click("#dc-cancel")
    p.click("#set-devices .dev-remove")
    _wait(p, "#dev-remove-yes")
    check("Settings (remove a device)", "#dev-remove-confirm")
    assert seen == ["First run", "Unlock", "Unlock (erase confirm)", "Chat thread", "Options sheet", "Devices menu",
                    "Errors (locked device)", "Errors (cut answer)", "Settings", "Settings (passphrase change)",
                    "Settings (change a device)", "Settings (remove a device)"]
    assert problems == {}, "%s at %s:\n%s" % (s.name, s.page.viewport_size, "\n".join("  %s: %r" % kv for kv in problems.items()))


# ---- every message of the Errors screen, not only 10 and 4 (the other eight): name, focus ring and hit area ----------------
def _errors_message(session, n, more_stubs):
    """Shows message `n` with the stub behaviour that the Errors tests use. Returns the selector to measure."""
    p = session.page
    first = lambda: p.evaluate("ttwui.app.session.state.backends.list().then(l => l[0].id)")
    session.goto()
    session.first_run()
    box = '#force-box [data-error="%d"]' % n
    if n == 1:
        (b,) = more_stubs(1)
        add_saved_devices(session, {"garage": b})
        b.stop()                                        # a closed port
        assert force(session, "garage", "Qwen/Qwen3.6-35B-A3B-Turbo")[0] == "1"
    elif n == 2:
        if session.origin == "serve":
            pytest.skip("through ttwui-serve no route is blocked: message 2 cannot show")
        session.stub.locked = True                      # the unlock route has no CORS here: the unlock click ends in message 2
        assert force(session, first(), "Qwen/Qwen3.6-35B-A3B-Turbo")[0] == "10"
        p.click("#force-box #err-unlock")
    elif n == 3:
        assert force(session, first(), "busy/model")[0] == "3"
    elif n == 5:
        session.stub.key = "test-key-kitchen-1111"      # the saved key is no longer accepted
        assert force(session, first(), "Qwen/Qwen3.6-35B-A3B-Turbo")[0] == "5"
    elif n == 6:
        p.reload()
        p.wait_for_selector("#un-pass")
        p.fill("#un-pass", "not-the-passphrase-1")
        p.click("#un-go")
        p.wait_for_selector("#un-error p", timeout=30000)
        return ""                                       # the whole Unlock screen: the message has no button of its own
    elif n == 7:
        assert force(session, first(), "drop/model")[0] == "7"
    elif n == 8:
        assert force(session, first(), "noload/model")[0] == "8"
    elif n == 9:
        p.evaluate("""async () => {
          for (const info of await indexedDB.databases()) {
            const db = await new Promise((ok, no) => { const r = indexedDB.open(info.name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
            for (const name of db.objectStoreNames) await new Promise((ok, no) => { const tx = db.transaction(name, 'readwrite'); tx.objectStore(name).clear(); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
            db.close();
          }
          localStorage.clear();
        }""")
        assert force(session, "no-such-device", "Qwen/Qwen3.6-35B-A3B-Turbo")[0] == "9"
    p.wait_for_selector(box, timeout=30000)
    return box


@pytest.mark.parametrize("n", [1, 2, 3, 5, 6, 7, 8, 9])
def test_every_errors_message_meets_the_hit_area_focus_and_name_rules(sized, more_stubs, n):
    s = sized
    scope = _errors_message(s, n, more_stubs)
    _settle(s.page)
    got = _check(s, "Errors (message %d)" % n, scope)
    assert got == {}, "%s at %s:\n%r" % (s.name, s.page.viewport_size, got)
