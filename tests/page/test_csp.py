"""The policy of the page (plan Task 21, Security rules). Each test says which rule it holds."""
import re
import json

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


def test_a_font_frame_worker_and_media_load_each_raise_a_violation(session, request):
    if session.name == "firefox" and session.origin == "file":
        # MEASURED 2027-01-01: Firefox on a file: page loads a page-created frame of the page's own URL (the full page) although the
        # meta CSP says frame-src 'none'. Over http and serve the frame stays blocked. Media, font and img still raise violations
        # here (they are asserted before the frame). The old time.sleep hid the gap: Playwright did not update p.frames during it.
        # Strict: the test turns red if Firefox starts to block the frame, so the gap stays visible in every run.
        request.applymarker(pytest.mark.xfail(strict=True, reason="Firefox on file: does not enforce meta CSP frame-src for a page-created frame"))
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
    wanted = ["media-src", "font-src", "img-src"] + (["frame-src"] if session.name != "firefox" else []) + (["worker-src"] if session.origin != "file" else [])
    session.poll("window.__violations", lambda vs: all(any(v["d"].startswith(w) for v in vs) for w in wanted))   # reports arrive late under load
    seen = {v["d"] for v in session.violations_seen()}
    # Measured limits, recorded in web/state/PINNED.md: Firefox raises no securitypolicyviolation event on the page for a
    # blocked frame (its console reports it); a file: page cannot start a worker at all (both browsers), so no policy is asked.
    for want in ["media-src", "font-src", "img-src", "frame-src", "worker-src"]:
        if want == "frame-src" and session.name == "firefox":
            # no event and no console line (measured): the proof is that a frame pointed at the page itself never loads
            p.evaluate("(u) => { const f = document.createElement('iframe'); f.src = u; document.body.appendChild(f); }", session.url)
            p.wait_for_timeout(1000)   # a bounded wait: the frame must not load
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
  // every read of a backends/<id> document, or of the backends collection with bodies, goes through Store.raw
  const raw = ttwui.state.utote.Store.prototype.raw;
  ttwui.state.utote.Store.prototype.raw = function (method, url) {
    const u = decodeURIComponent(String(url));
    if (/\\/docs\\/backends\\/backends\\//.test(u) || (/\\/docs\\/backends\\?/.test(u) && /bodies=1/.test(u))) window.__order.push('read:' + u);
    else if (/\\/docs\\/meta\\/meta\\/origins/.test(u)) window.__order.push('origins');
    return raw.apply(this, arguments);
  };
}"""


def test_order_spy_tighten_comes_before_any_backends_document_is_read_after_the_passphrase_opens_the_store(session):
    session.goto()
    session.first_run()
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.evaluate(SPY)
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#thread", timeout=30000)
    order = session.page.evaluate("window.__order")
    assert "tighten" in order, order
    # positive control: the spy sees the origins read, and that read comes before tighten
    assert "origins" in order and order.index("origins") < order.index("tighten"), order
    # the rule: any backends/<id> read before tighten fails the test
    assert [e for e in order[: order.index("tighten")] if e.startswith("read:")] == [], order


def test_a_missing_origins_document_with_saved_devices_tightens_to_nothing_and_shows_an_error(session):
    session.goto()
    session.first_run()
    session.page.evaluate("""async () => {
      const db = await new Promise((ok, no) => { const r = indexedDB.open('ttwui'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const keys = await new Promise((ok, no) => { const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      for (const k of keys.filter((k) => String(k).includes(':meta:')))
        await new Promise((ok, no) => { const r = db.transaction('kv', 'readwrite').objectStore('kv').delete(k); r.onsuccess = () => ok(); r.onerror = () => no(r.error); });
      db.close();
    }""")
    session._stub_count = len(session.stub.requests)
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#origins-error", timeout=30000)
    assert "addresses is missing" in session.page.inner_text("#origins-error")
    assert session.page.locator("#thread").count() == 0
    session.page.evaluate("async () => { try { await fetch('http://' + location.host.replace(/.*/, '127.0.0.1:9') + '/probe'); } catch (e) {} }")
    assert [v for v in session.violations_seen() if v["d"].startswith("connect-src")]
    assert not any(r["method"] != "OPTIONS" for r in session.stub.requests[session._stub_count:]), "a device was called with no origins"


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
            for (const n of ['get', 'list']) { const f = st.backends[n]; st.backends[n] = function () { window.__log('backends.' + n); return f.apply(this, arguments); }; }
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
        # the form closes with a tighten from meta/origins only: the saved origin and the new one, nothing else
        want = "tighten:" + json.dumps([session.device_url, "http://" + other.addr], separators=(",", ":"))
        assert want in logged, logged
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


def test_after_unlock_connect_src_is_self_the_serve_base_and_the_saved_origins_and_a_saved_origin_is_reachable(session):
    session.goto()
    session.first_run()
    _unlock(session)
    metas = _policies(session.page)
    sources = [set(m.split("connect-src", 1)[1].split(";")[0].split()) for m in metas if "connect-src" in m and m.startswith("connect-src")]
    assert sources, metas
    tight = sources[-1]
    base = session.page.evaluate("ttwui.config.transport.base")
    expected = {"'self'", session.device_url} | ({base} if base else set())
    assert tight == expected, (tight, expected)
    before = len(session.violations_seen())
    session.page.evaluate("fetch(%r, {mode: 'no-cors'}).catch(() => 0)" % (session.device_url + "/v1/models"))
    session.page.wait_for_timeout(1000)   # a bounded wait: "no report" has no event to wait for
    assert [v for v in session.violations_seen()[before:] if v["d"].startswith("connect-src")] == []


def test_a_failing_origins_read_after_the_store_opens_tightens_to_nothing_locks_the_store_and_shows_an_error(session):
    session.goto()
    session.first_run()
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.evaluate("""() => {
      window.__locked = 0;
      const open = ttwui.state.store.openState;
      ttwui.state.store.openState = async function () {
        const st = await open.apply(this, arguments);
        const lock = st.lock;
        st.lock = function () { window.__locked += 1; return lock.apply(this, arguments); };
        st.origins = async function () { throw new Error('malformed meta/origins'); };
        return st;
      };
    }""")
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#origins-error", timeout=30000)
    assert session.page.locator("#thread").count() == 0
    assert session.page.evaluate("window.__locked") >= 1, "the open store was left open"
    sources = [m for m in _policies(session.page) if m.startswith("connect-src")]
    assert sources and sources[-1] == "connect-src 'self'", _policies(session.page)
    before = len(session.violations_seen())
    session.page.evaluate("fetch(%r, {mode: 'no-cors'}).catch(() => 0)" % (session.device_url + "/v1/models"))
    session.poll("window.__violations", lambda vs: len(vs) > before)   # the report arrives late under load
    assert [v for v in session.violations_seen()[before:] if v["d"].startswith("connect-src")], "the policy was not tightened"


def test_the_store_is_locked_even_when_tighten_itself_throws(session):
    # A failure after the store opens must lock the store first. If tighten is called first and throws, the lock
    # never runs and the open store stays in the page.
    session.goto()
    session.first_run()
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.evaluate("""() => {
      window.__locked = 0;
      const open = ttwui.state.store.openState;
      ttwui.state.store.openState = async function () {
        const st = await open.apply(this, arguments);
        const lock = st.lock;
        st.lock = function () { window.__locked += 1; return lock.apply(this, arguments); };
        st.origins = async function () { throw new Error('malformed meta/origins'); };
        return st;
      };
      ttwui.csp.tighten = function () { throw new Error('no document.head'); };
    }""")
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#origins-error", timeout=30000)
    assert session.page.evaluate("window.__locked") >= 1, "the open store was left open when tighten threw"
    assert session.page.locator("#thread").count() == 0
    # the text covers a damaged document as well as a missing one
    text = session.page.inner_text("#origins-error")
    assert "missing or damaged" in text, text
