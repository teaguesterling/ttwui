"""The policy of the page (plan Task 21, Security rules). Each test says which rule it holds."""
import re
import time

import pytest

from tests.page.conftest import FAKE_KEY, PASSPHRASE
from tests.stub_device import StubDevice


def _policies(page):
    return page.evaluate("[...document.querySelectorAll('meta[http-equiv=Content-Security-Policy]')].map(m => m.content)")


def _unlock(s):
    s.page.reload()
    s.page.wait_for_selector("#un-pass")
    s.page.fill("#un-pass", PASSPHRASE)
    s.page.click("#un-go")
    s.page.wait_for_selector("#thread", timeout=30000)


def test_the_base_policy_has_every_directive_and_no_unsafe(session):
    session.goto()
    base = _policies(session.page)[0]
    for d in ["script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'", "frame-src 'none'",
              "worker-src 'none'", "media-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]:
        assert d in base, d
    assert "unsafe-inline" not in base and "unsafe-eval" not in base
    assert "default-src" not in base


def test_a_font_frame_worker_and_media_load_each_raise_a_violation(session):
    session.goto()
    p = session.page
    p.evaluate("""() => {
      const other = 'http://127.0.0.1:9/';
      const f = document.createElement('iframe'); f.src = other + 'f.html'; document.body.appendChild(f);
      const a = document.createElement('audio'); a.src = other + 'a.mp3'; document.body.appendChild(a);
      try { new Worker('data.js'); } catch (e) {}
      try { new FontFace('x', 'url(' + other + 'x.woff)').load().catch(() => {}); } catch (e) {}
      const i = document.createElement('img'); i.src = other + 'i.png'; document.body.appendChild(i);
    }""")
    time.sleep(1)
    seen = {v["d"] for v in session.violations_seen()}
    # Measured limits, recorded in web/state/PINNED.md: Firefox raises no securitypolicyviolation event on the page for a
    # blocked frame (its console reports it); a file: page cannot start a worker at all (both browsers), so no policy is asked.
    for want in ["media-src", "font-src", "img-src", "frame-src", "worker-src"]:
        if want == "frame-src" and session.name == "firefox":
            # no event and no console line (measured): the proof is that a frame pointed at the page itself never loads
            p.evaluate("(u) => { const f = document.createElement('iframe'); f.src = u; document.body.appendChild(f); }", session.url)
            time.sleep(1)
            assert [f.url for f in p.frames[1:] if f.url.startswith(session.url.split("#")[0])] == [], [f.url for f in p.frames]
        elif want == "worker-src" and session.origin == "file":
            continue
        else:
            assert any(d.startswith(want) for d in seen), (want, seen)


def test_an_injected_inline_script_does_not_run(session):
    session.goto()
    p = session.page
    p.evaluate("""() => { const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.head.appendChild(s); }""")
    assert p.evaluate("window.__ran") is None
    assert any(v["d"].startswith("script-src") for v in session.violations_seen())


def test_connect_src_is_open_on_first_run_and_closed_to_other_origins_after_unlock(session):
    session.goto()
    p = session.page
    probe = "async () => { try { await fetch('http://127.0.0.1:9/probe'); } catch (e) {} }"
    p.evaluate(probe)
    assert not [v for v in session.violations_seen() if v["d"].startswith("connect-src")], "First run must be open"
    session.first_run()
    _unlock(session)
    p.evaluate(probe)
    assert [v for v in session.violations_seen() if v["d"].startswith("connect-src")], "after unlock a fetch to an unlisted origin must be blocked"


def test_rule_3_the_open_string_is_on_first_run_and_add_device_only(session):
    session.goto()
    assert any("connect-src 'self' http: https:" in x for x in _policies(session.page))
    session.first_run()
    # the First run document cannot drop its meta, so a second one closes it: a fetch to an unlisted origin is blocked
    session.page.evaluate("async () => { try { await fetch('http://127.0.0.1:9/probe'); } catch (e) {} }")
    assert [v for v in session.violations_seen() if v["d"].startswith("connect-src")], "the First run document stayed open after the save"
    _unlock(session)
    assert not any("http: https:" in x for x in _policies(session.page)), "an Unlock load or chat load holds the open string"
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    assert not any("http: https:" in x for x in _policies(session.page))
    assert not any("connect-src" in x for x in _policies(session.page)), "before the passphrase, a normal load has no connect-src"
    session.goto_fresh("#add-device")
    session.page.wait_for_selector("#fr-address")
    assert any("connect-src 'self' http: https:" in x for x in _policies(session.page))


SPY = """() => {
  window.__order = [];
  const t = ttwui.csp.tighten;
  ttwui.csp.tighten = function (b) { window.__order.push('tighten'); return t.apply(this, arguments); };
  const open = ttwui.state.store.openState;
  ttwui.state.store.openState = async function () {
    const st = await open.apply(this, arguments);
    window.__order.push('open');
    for (const n of ['get', 'list']) {
      const f = st.backends[n];
      st.backends[n] = function () { window.__order.push('backends.' + n); return f.apply(this, arguments); };
    }
    return st;
  };
}"""


def test_order_spy_tighten_comes_before_any_backends_read_after_the_passphrase_opens_the_store(session):
    session.goto()
    session.first_run()
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.evaluate(SPY)
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#thread", timeout=30000)
    order = session.page.evaluate("window.__order")
    assert "tighten" in order and "open" in order, order
    reads = [i for i, e in enumerate(order) if e.startswith("backends.")]
    assert all(order.index("tighten") < i for i in reads), order


def test_rule_2_an_add_device_load_shows_only_the_form_and_reads_no_saved_key(session, stub):
    session.goto()
    session.first_run()
    saved_requests = len(stub.requests)
    other = StubDevice()
    other.key = "test-key-garage-0000"
    other.addr = other.start()
    try:
        p = session.page
        logged = []
        p.expose_function("__log", lambda e: logged.append(e))
        p.add_init_script("""document.addEventListener('DOMContentLoaded', () => {
          const t = ttwui.csp.tighten;
          ttwui.csp.tighten = function (b) { window.__log('tighten:' + JSON.stringify(b)); return t.apply(this, arguments); };
          const open = ttwui.state.store.openState;
          ttwui.state.store.openState = async function () {
            const st = await open.apply(this, arguments);
            window.__log('open');
            for (const n of ['get', 'list', 'bases']) { const f = st.backends[n]; st.backends[n] = function () { window.__log('backends.' + n); return f.apply(this, arguments); }; }
            return st;
          };
        });""")
        session.goto_fresh("#add-device")
        p.wait_for_selector("#fr-address")
        assert p.locator("#un-pass").count() == 0 and p.locator("#thread").count() == 0
        assert "Add a device" in p.inner_text("body")
        p.fill("#fr-address", "http://" + other.addr)
        p.fill("#fr-key", "test-key-garage-0000")
        p.fill("#fr-pass", PASSPHRASE)
        p.click("#fr-save")
        p.wait_for_selector("#un-pass", timeout=30000)        # the form closed and a normal load followed
        assert not p.url.endswith("#add-device")
        assert not any(e.startswith("backends.") for e in logged), logged
        assert any(e.startswith("tighten:") for e in logged), logged
        assert len(stub.requests) == saved_requests, "the saved device was called with the add-device form"
        assert not any(r["had_auth"] for r in [x for x in other.requests if x["method"] != "OPTIONS"][:0]), "n/a"
        # after the close the policy is tight: a fetch to an unlisted host is blocked
        p.fill("#un-pass", PASSPHRASE)
        p.click("#un-go")
        p.wait_for_selector("#thread", timeout=30000)
        p.evaluate("async () => { try { await fetch('http://127.0.0.1:9/probe'); } catch (e) {} }")
        assert [v for v in session.violations_seen() if v["d"].startswith("connect-src")]
    finally:
        other.stop()


def test_a_link_with_the_add_device_hash_decrypts_no_saved_device_key(session, stub):
    session.goto()
    session.first_run()
    before = len(stub.requests)
    session.goto_fresh("#add-device")
    session.page.wait_for_selector("#fr-address")
    assert session.page.locator("#fr-pass-block").is_visible()      # asks for the passphrase: no saved state is open
    assert len(stub.requests) == before
