"""Task 22: Settings. Keys, themes, the passphrase change and the device list."""
import re
import time

from tests.page.conftest import FAKE_KEY, PASSPHRASE, add_saved_devices, dump_storage, whole_page_text
from tests.page.test_csp import _policies

NEW_PASS = "mulberry-newer-1"


def _settings(session):
    session.page.click("#top-settings")
    session.page.wait_for_selector("#settings #set-theme", timeout=20000)
    session.page.wait_for_selector("#set-devices [data-device]", timeout=20000)


def _relock_and_unlock(session, passphrase):
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.fill("#un-pass", passphrase)
    session.page.click("#un-go")


def _result_text(p, selector, timeout=30.0):
    end = time.monotonic() + timeout
    text = ""
    while time.monotonic() < end and not text:
        text = p.inner_text(selector)
        p.wait_for_timeout(100)
    return text


def _wait(session, expr, want, timeout=15.0):
    end = time.monotonic() + timeout
    got = None
    while time.monotonic() < end:
        got = session.page.evaluate(expr)
        if got == want:
            return
        session.page.wait_for_timeout(50)
    raise AssertionError("%s gave %r, wanted %r" % (expr, got, want))


def _connect_src(page):
    metas = [m for m in _policies(page) if m.startswith("connect-src")]
    return set(metas[-1].split()[1:]) if metas else None


def _expected_connect_src(page, origins):
    """'self', the ttwui-serve base (when the configuration has one) and the saved origins: nothing else."""
    base = page.evaluate("ttwui.config.transport.base")
    return {"'self'"} | ({base} if base else set()) | set(origins)


def _origin_blocked(session, origin, expect=False):
    """True when a fetch to `origin` makes a connect-src violation. `expect=True` polls until one arrives (a slow report
    under load is not a miss) up to a 15 s deadline. `expect=False` waits a bounded 1 s: "no report" has no event to wait for."""
    before = len(session.violations_seen())
    session.page.evaluate("fetch(%r, {mode: 'no-cors'}).catch(() => 0)" % (origin + "/v1/models"))

    def seen():
        return [v for v in session.violations_seen()[before:] if v["d"].startswith("connect-src")]
    if not expect:
        session.page.wait_for_timeout(1000)
        return bool(seen())
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        if seen():
            return True
        session.page.wait_for_timeout(50)
    return False


def test_theme_mode_and_lock_time_survive_a_reload(session):
    session.goto()
    session.first_run()
    _settings(session)
    session.page.select_option("#set-theme", "solarized")
    session.page.click("#set-look-dark")
    session.page.select_option("#set-lock", "30")
    _wait(session, "ttwui.app.session.state.settings.get('lockMinutes')", 30)
    _wait(session, "ttwui.app.session.state.settings.get('theme')", "solarized")
    _wait(session, "ttwui.app.session.state.settings.get('mode')", "dark")
    assert session.page.get_attribute("#app", "data-theme") == "solarized"
    assert session.page.get_attribute("#app", "data-mode") == "dark"
    _relock_and_unlock(session, PASSPHRASE)
    session.page.wait_for_selector("#thread", timeout=30000)
    assert session.page.get_attribute("#app", "data-theme") == "solarized"
    assert session.page.get_attribute("#app", "data-mode") == "dark"
    _settings(session)
    assert session.page.input_value("#set-lock") == "30"
    assert session.page.get_attribute("#set-look-dark", "aria-pressed") == "true"


def test_a_device_key_is_never_shown_back_in_settings(session):
    session.goto()
    session.first_run()
    _settings(session)
    p = session.page
    assert "Key set" in p.inner_text("#set-devices")
    p.click(".dev-change")
    p.wait_for_selector("#dc-key")
    assert p.input_value("#dc-key") == ""
    assert "A new address needs Remove, then Add a device." in p.inner_text("#dc-note")
    shown = whole_page_text(p) + p.inner_text("body")
    values = p.evaluate("Array.from(document.querySelectorAll('input, textarea, select')).map(e => e.value + ' ' + (e.placeholder || '')).join('\\n')")
    for piece in (FAKE_KEY, "kitchen-0000", "test-key-k"):
        assert piece not in shown and piece not in values, piece
    # the address is a plain field and may show; the key never does
    assert p.input_value("#dc-address") == session.device_url


def test_change_passphrase_re_seals_and_the_old_one_no_longer_unlocks(session):
    session.goto()
    session.first_run()
    _settings(session)
    p = session.page
    p.click("#set-pass-open")
    p.fill("#cp-old", PASSPHRASE)
    p.fill("#cp-new", NEW_PASS)
    p.fill("#cp-confirm", NEW_PASS)
    p.click("#cp-go")
    session_text = None
    end = time.monotonic() + 30
    while time.monotonic() < end:
        session_text = p.inner_text("#cp-result")
        if session_text:
            break
        p.wait_for_timeout(100)
    assert "is changed" in session_text, session_text
    assert [p.input_value(i) for i in ("#cp-old", "#cp-new", "#cp-confirm")] == ["", "", ""]
    for text in (PASSPHRASE, NEW_PASS):
        assert text not in whole_page_text(p) and text not in dump_storage(p)
    _relock_and_unlock(session, PASSPHRASE)                 # the old one
    p.wait_for_selector("#un-error:not([hidden])", timeout=30000)
    assert p.locator("#thread").count() == 0
    p.fill("#un-pass", NEW_PASS)                            # the new one
    p.click("#un-go")
    p.wait_for_selector("#thread", timeout=30000)


def test_a_refused_new_passphrase_changes_nothing_and_the_message_does_not_contain_it(session):
    session.goto()
    session.first_run()
    _settings(session)
    p = session.page
    p.click("#set-pass-open")
    note = p.inner_text("#cp-note").lower()
    for phrase in ("lose this passphrase", "threads are lost", "no lockout", "no recovery", "screen, not a guarantee"):
        assert phrase in note, phrase
    for typed, want in (("abc1234", "at least 8"), ("trustno1", "common"), (NEW_PASS, "not the same")):
        p.fill("#cp-old", PASSPHRASE)
        p.fill("#cp-new", typed)
        p.fill("#cp-confirm", typed if typed != NEW_PASS else "mulberry-newer-2")
        p.click("#cp-go")
        end = time.monotonic() + 30
        text = ""
        while time.monotonic() < end and not text:
            text = p.inner_text("#cp-result")
            p.wait_for_timeout(100)
        assert want in text, (typed, text)
        assert typed not in whole_page_text(p) and typed not in text
        assert [p.input_value(i) for i in ("#cp-old", "#cp-new", "#cp-confirm")] == ["", "", ""]
        p.evaluate("document.getElementById('cp-result').textContent = ''")
    p.fill("#cp-old", "not-the-old-one-1")
    p.fill("#cp-new", NEW_PASS)
    p.fill("#cp-confirm", NEW_PASS)
    p.click("#cp-go")
    end = time.monotonic() + 30
    text = ""
    while time.monotonic() < end and not text:
        text = p.inner_text("#cp-result")
        p.wait_for_timeout(100)
    assert "current passphrase is wrong" in text and "not-the-old-one-1" not in whole_page_text(p)
    _relock_and_unlock(session, PASSPHRASE)                 # nothing changed: the old one still opens
    p.wait_for_selector("#thread", timeout=30000)


def test_remove_asks_for_a_confirm_removes_the_device_only_and_tightens_the_policy(session, more_stubs):
    (b,) = more_stubs(1)
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": b})
    session.page.evaluate("ttwui.app.session.state.threads.put('t1', {name: 'keep me', device: 'garage', options: null, records: []})")
    _settings(session)
    p = session.page
    assert not _origin_blocked(session, "http://" + b.addr), "positive control: the saved origin is allowed before the remove"
    p.click('[data-device="garage"] .dev-remove')
    assert "Your threads and settings stay" in p.inner_text("#dev-remove-confirm")
    p.click("#dev-remove-no")
    assert p.locator('[data-device="garage"]').count() == 1
    p.click('[data-device="garage"] .dev-remove')
    p.click("#dev-remove-yes")
    p.wait_for_selector('[data-device="garage"]', state="detached", timeout=20000)
    assert p.evaluate("ttwui.app.session.state.threads.get('t1').then(t => t && t.name)") == "keep me"
    ids = p.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))")
    assert "garage" not in ids and len(ids) == 1
    assert p.evaluate("ttwui.app.session.state.origins()") == [session.device_url]
    assert _origin_blocked(session, "http://" + b.addr, expect=True), "the removed origin is still allowed by the policy"
    assert not _origin_blocked(session, session.device_url), "the remaining device was blocked too"
    assert _connect_src(p) == _expected_connect_src(p, [session.device_url]), _connect_src(p)


def test_add_a_device_runs_the_connection_test_and_saves_it(session, more_stubs):
    (b,) = more_stubs(1)
    session.goto()
    session.first_run()
    _settings(session)
    session.page.click("#set-add-device")
    session.page.wait_for_selector("#fr-address", timeout=30000)
    assert session.page.url.endswith("#add-device")
    session.page.fill("#fr-address", "http://" + b.addr)
    session.page.fill("#fr-key", FAKE_KEY)
    session.page.fill("#fr-pass", PASSPHRASE)
    before = len(b.requests)
    session.page.click("#fr-save")
    session.page.wait_for_selector("#un-pass", timeout=30000)       # saved; the form reloads to a normal load
    assert len(b.requests) > before, "the connection test was not run"
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#thread", timeout=30000)
    # the policy lists both origins, from meta/origins, and nothing else
    assert _connect_src(session.page) == _expected_connect_src(session.page, [session.device_url, "http://" + b.addr]), _connect_src(session.page)
    _settings(session)
    assert session.page.locator("#set-devices [data-device]").count() == 2


def test_change_updates_the_key_and_keeps_the_policy(session, more_stubs):
    (b,) = more_stubs(1)
    session.stub.key = "test-key-kitchen-1111"
    session.goto()
    session.first_run(key="test-key-kitchen-1111")
    add_saved_devices(session, {"garage": b})
    _settings(session)
    p = session.page
    a_id = [i for i in p.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if i != "garage"][0]
    # a new key on the same address
    session.stub.key = "test-key-kitchen-2222"
    p.click('[data-device="%s"] .dev-change' % a_id)
    p.fill("#dc-key", "test-key-kitchen-2222")
    p.click("#dc-save")
    p.wait_for_selector("#dc-key", state="detached", timeout=20000)
    assert p.evaluate("ttwui.app.session.state.backends.get(%r).then(d => d.key)" % a_id) == "test-key-kitchen-2222"
    assert p.evaluate("ttwui.app.session.state.origins()") and set(p.evaluate("ttwui.app.session.state.origins()")) == {session.device_url, "http://" + b.addr}
    assert set(p.evaluate("ttwui.app.session.state.origins()")) == {session.device_url, "http://" + b.addr}
    assert _connect_src(p) == _expected_connect_src(p, [session.device_url, "http://" + b.addr]), _connect_src(p)


def test_change_to_an_address_that_is_not_this_devices_is_refused_before_any_request(session, more_stubs):
    (c,) = more_stubs(1)
    session.goto()
    session.first_run()
    _settings(session)
    p = session.page
    p.click(".dev-change")
    p.fill("#dc-address", "http://" + c.addr)
    p.click("#dc-test")
    text = _result_text(p, "#dc-result")
    assert "keeps its address" in text, text
    p.click("#dc-save")
    p.wait_for_timeout(1000)
    assert c.requests == [], "the unsaved device was called"
    assert p.evaluate("ttwui.app.session.state.origins()") == [session.device_url]


def test_change_to_another_saved_devices_address_is_refused_and_its_key_goes_nowhere(session, more_stubs):
    (b,) = more_stubs(1)
    b.key = "test-key-garage-3333"
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": b})
    _settings(session)
    p = session.page
    a_id = [i for i in p.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if i != "garage"][0]
    p.click('[data-device="%s"] .dev-change' % a_id)
    p.fill("#dc-address", "http://" + b.addr)
    p.click("#dc-test")
    assert "keeps its address" in _result_text(p, "#dc-result")
    p.click("#dc-save")
    p.wait_for_timeout(1000)
    assert b.requests == [], "a request reached the other device: %r" % b.requests
    assert b.last_auth is None
    assert p.evaluate("ttwui.app.session.state.backends.get(%r).then(d => d.address)" % a_id) == session.stub.addr


def test_remove_tightens_the_policy_even_when_the_store_write_throws(session, more_stubs):
    (b,) = more_stubs(1)
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": b})
    _settings(session)
    p = session.page
    p.evaluate("""() => { const st = ttwui.app.session.state; const real = st.backends.remove;
      st.backends.remove = async function () { await real.apply(this, arguments); throw new Error('write failed'); }; }""")
    p.click('[data-device="garage"] .dev-remove')
    p.click("#dev-remove-yes")
    p.wait_for_selector("#dev-remove-error", timeout=20000)
    assert p.evaluate("ttwui.app.session.state.origins()") == [session.device_url]
    assert _connect_src(p) == _expected_connect_src(p, [session.device_url]), _connect_src(p)
    assert _origin_blocked(session, "http://" + b.addr, expect=True)


def test_no_console_message_holds_a_key_or_a_passphrase_through_settings(session, more_stubs):
    (b,) = more_stubs(1)
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": b})
    _settings(session)
    p = session.page
    session.stub.key = "test-key-kitchen-2222"
    a_id = [i for i in p.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if i != "garage"][0]
    p.click('[data-device="%s"] .dev-change' % a_id)
    p.fill("#dc-key", "test-key-kitchen-2222")
    p.click("#dc-save")
    p.wait_for_selector("#dc-key", state="detached", timeout=20000)
    p.click("#set-pass-open")
    for old, new in (("not-the-old-one-1", NEW_PASS), (PASSPHRASE, NEW_PASS)):
        p.fill("#cp-old", old); p.fill("#cp-new", new); p.fill("#cp-confirm", new)
        p.click("#cp-go")
        _result_text(p, "#cp-result")
        p.evaluate("document.getElementById('cp-result').textContent = ''")
    p.click('[data-device="garage"] .dev-remove')
    p.click("#dev-remove-yes")
    p.wait_for_selector('[data-device="garage"]', state="detached", timeout=20000)
    p.evaluate("console.log('console-probe')")
    p.wait_for_timeout(300)
    assert any("console-probe" in t for _, t in session.console), "positive control: the listener must see a console message"
    text = "\n".join(t for _, t in session.console)
    for secret in (FAKE_KEY, "kitchen-0000", "kitchen-2222", PASSPHRASE, NEW_PASS, "not-the-old-one-1"):
        assert secret not in text, secret


def test_lock_now_locks_the_store_and_the_unlock_screen_shows(session):
    session.goto()
    session.first_run()
    _settings(session)
    # CISO F3: a lock empties ttwui.app.session, so the test keeps the store object it asks afterwards.
    session.page.evaluate("() => { window.__store = ttwui.app.session.state; }")
    session.page.click("#set-lock-now")
    session.page.wait_for_selector("#un-pass", timeout=20000)
    assert session.page.locator("#thread").count() == 0 and session.page.locator("#settings").count() == 0
    assert session.page.evaluate("() => ttwui.app.session === undefined"), "a lock leaves no session"
    code = session.page.evaluate("window.__store.backends.list().then(() => 'opened', e => e.code)")
    assert code == "locked"


def test_settings_says_no_static_mode_or_server_mode(session):
    session.goto()
    session.first_run()
    _settings(session)
    text = session.page.inner_text("body").lower()
    assert not re.search(r"(static|server) mode", text)
    assert "connection" not in text and "restore" not in text      # left out in version one


def test_an_https_device_on_a_saved_http_devices_host_and_port_is_a_separate_device(session):
    """CISO F8. The id once left out the scheme: adding https://host:port over a saved http://host:port replaced that
    device and its key. The ids come from the page's own function; the https device has another (fake) key."""
    session.goto()
    session.first_run()
    p = session.page
    http_id = p.evaluate("ttwui.ui.firstRun.backendId('http', %r)" % session.stub.addr)
    https_id = p.evaluate("ttwui.ui.firstRun.backendId('https', %r)" % session.stub.addr)
    assert http_id != https_id
    assert p.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") == [http_id]
    # what the add form saves for the https address
    p.evaluate("""async ([id, addr]) => { await ttwui.app.session.state.backends.put({id, name: id, kind: 'device', scheme: 'https', address: addr, key: 'test-key-kitchen-9999'}); }""",
               [https_id, session.stub.addr])
    devices = p.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => [d.id, d.scheme, d.key]))")
    assert sorted(devices) == sorted([[http_id, "http", FAKE_KEY], [https_id, "https", "test-key-kitchen-9999"]]), "a device was replaced"
    assert sorted(p.evaluate("ttwui.app.session.state.origins()")) == sorted([session.device_url, "https://" + session.stub.addr])
    # a request to the https origin must not carry the http device's key: the stub is plain http, so the TLS hello reaches it
    # as garbage and it sees no request at all, and certainly none with the key
    before = len(session.stub.requests)
    session.stub.last_auth = None
    p.evaluate("""async (id) => { try { const ctx = await ttwui.app.session.ctxFor(id);
      await ttwui.backends.device.deviceJson(ctx, 'v1', '/models', {timeoutMs: 3000}); } catch (e) { } }""", https_id)
    assert session.stub.last_auth is None, "the stub saw an Authorization on a call meant for the https origin"
    assert len(session.stub.requests) == before


def test_the_store_itself_refuses_a_change_of_address_with_the_page_check_bypassed(session, more_stubs):
    """Reviewer D1 (PR 13). The page check (`reachable`) and the store check (`store.backends.change`) are one rule in two
    places. This calls the store from the page context, so a relaxed node test cannot hide a relaxed store check."""
    (b,) = more_stubs(1)
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": b})
    p = session.page
    a_id = [i for i in p.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if i != "garage"][0]
    code = p.evaluate("""async ([id, addr]) => {
      const st = ttwui.app.session.state;
      try { await st.backends.change({id, name: id, kind: 'device', scheme: 'http', address: addr, key: 'test-key-kitchen-2222'}); return 'accepted'; }
      catch (e) { return e.code; }
    }""", [a_id, b.addr])                                    # another saved device's address
    assert code == "origin-not-allowed", code
    new_addr = p.evaluate("""async (id) => {
      const st = ttwui.app.session.state;
      try { await st.backends.change({id, name: id, kind: 'device', scheme: 'https', address: (await st.backends.get(id)).address, key: 'test-key-kitchen-2222'}); return 'accepted'; }
      catch (e) { return e.code; }
    }""", a_id)                                              # the same address under another scheme is another origin
    assert new_addr == "origin-not-allowed", new_addr
    kept = p.evaluate("ttwui.app.session.state.backends.get(%r).then(d => [d.scheme, d.address, d.key])" % a_id)
    assert kept == ["http", session.stub.addr, FAKE_KEY], "the device was changed"
    assert b.requests == [] and b.last_auth is None
