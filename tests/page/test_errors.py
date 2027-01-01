"""Task 24: the ten messages of the Errors screen, each forced by a stub behaviour (UI design, Errors; layout Errors.html)."""
import time

import pytest

from tests.page.conftest import FAKE_KEY, PASSPHRASE, add_saved_devices, device_key, force, start_force, wait_force


def _first_id(session):
    return session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l[0].id)")


def _ready(session):
    session.goto()
    session.first_run()
    return _first_id(session)


def _shown(session, model, **params):
    return force(session, _first_id(session), model, **params)


def _wait_note(page, number, timeout=20.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        loc = page.locator('#force-box [data-error="%s"]' % number)
        if loc.count():
            return loc.first.inner_text()
        page.wait_for_timeout(100)
    raise AssertionError("message %s did not show; the box holds %r" % (number, page.inner_text("#force-box")))


def _no_number_or_mode(text):
    import re
    text = re.sub(r"https?-[0-9A-Za-z-]+", "DEVICE", text)          # a device's name is its saved id: it holds the address digits
    assert not re.search(r"\b[1-5][0-9][0-9]\b", re.sub(r"\b(300|1200|4800)\b", "", text)), text
    assert not re.search(r"\bmode\b|static|\bstatus\b", text, re.I), text


# 1 a closed port
def test_message_1_a_device_that_is_down(session, more_stubs):
    (b,) = more_stubs(1)
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": b})
    b.stop()                                                   # the port is closed now
    shown = force(session, "garage", "Qwen/Qwen3.6-35B-A3B-Turbo")
    assert shown and shown[0] == "1", shown
    assert "garage" in shown[2] and "cannot reach" in shown[2]
    _no_number_or_mode(shown[2])
    assert session.page.locator("#force-box #err-retry").count() == 1 and session.page.locator("#force-box #err-settings").count() == 1


# 2 a route of a class with no CORS under the direct method (the unlock route), and a locked device, through the button
def test_message_2_a_route_the_browser_blocks_and_message_10_first(session):
    if session.origin == "serve":
        return                                                 # through ttwui-serve no route is blocked: see the test of message 10
    session.goto()
    session.first_run()
    session.stub.locked = True                                 # account class has no CORS by default: the unlock call is blocked
    shown = force(session, _first_id(session), "Qwen/Qwen3.6-35B-A3B-Turbo")
    assert shown and shown[0] == "10", shown
    session.page.click("#force-box #err-unlock")
    text = _wait_note(session.page, 2)
    assert "browser blocks" in text, text
    _no_number_or_mode(text)
    assert session.page.locator("#force-box [data-error]").count() == 1, "the message of the locked device is not replaced"
    assert session.stub.locked is True, "the unlock call must not have reached the device"


# 3 busy
def test_message_3_queue_is_full(session):
    shown = (_ready(session), _shown(session, "busy/model"))[1]
    assert shown and shown[0] == "3", shown
    assert "is busy" in shown[2] and "Yours was not sent" in shown[2]
    _no_number_or_mode(shown[2])


# 4 cut
def test_message_4_answer_was_cut_and_shows_the_limit_in_effect(session):
    _ready(session)
    shown = _shown(session, "cut/model", max_tokens=300)
    assert shown and shown[0] == "4", shown
    assert "cut off at 300 tokens" in shown[2], shown[2]
    assert "512 tokens" not in shown[2], "the layout's example limit must not show"
    assert "Continue with 1200 tokens" in shown[2], shown[2]        # four times the limit in effect


def test_message_4_default_limit_is_1200_and_continue_is_capped(session):
    _ready(session)
    shown = _shown(session, "cut/model")
    assert "cut off at 1200 tokens" in shown[2] and "Continue with 4800 tokens" in shown[2], shown[2]
    shown = _shown(session, "cut/model", max_tokens=20000)
    assert "Continue with 32768 tokens" in shown[2], shown[2]


# 5 key rejected
def test_message_5_key_was_rejected(session):
    _ready(session)
    session.stub.key = "test-key-kitchen-1111"                  # the saved key is no longer accepted
    shown = _shown(session, "Qwen/Qwen3.6-35B-A3B-Turbo")
    assert shown and shown[0] == "5", shown
    assert "did not accept this key" in shown[2] and "Paste a new key" in shown[2]
    assert FAKE_KEY not in shown[2] and "kitchen-0000" not in shown[2]
    _no_number_or_mode(shown[2])


# 6 the passphrase
def test_message_6_unlock_failed_uses_the_same_text(session):
    session.goto()
    session.first_run()
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.fill("#un-pass", "not-the-passphrase-1")
    session.page.click("#un-go")
    session.page.wait_for_selector("#un-error p", timeout=30000)
    text = session.page.inner_text("#un-error")
    assert text == session.page.evaluate("ttwui.ui.errors.plain(6)"), text
    assert "Caps Lock" in text and "not-the-passphrase-1" not in text
    assert session.page.locator("#un-erase").count() == 1          # the way out of message 6 is on the Unlock screen


# 7 answer stopped part way
def test_message_7_the_connection_dropped_mid_answer(session):
    _ready(session)
    shown = _shown(session, "drop/model")
    assert shown and shown[0] == "7", shown
    assert "dropped during this answer" in shown[2] and "not complete" in shown[2]
    _no_number_or_mode(shown[2])


def test_message_7_an_error_event_is_not_a_finished_answer(session):
    _ready(session)
    shown = _shown(session, "err/model")
    assert shown and shown[0] == "7", shown


# 8 a model did not load
def test_message_8_a_model_did_not_load(session):
    _ready(session)
    shown = _shown(session, "noload/model")
    assert shown and shown[0] == "8", shown
    assert "could not load noload/model" in shown[2], shown[2]
    _no_number_or_mode(shown[2])


# 9 the saved keys are gone
def test_message_9_after_the_browser_store_is_cleared(session):
    _ready(session)
    session.page.evaluate("""async () => {
      const dbs = await indexedDB.databases();
      for (const info of dbs) {
        const db = await new Promise((ok, no) => { const r = indexedDB.open(info.name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
        for (const name of db.objectStoreNames) {
          await new Promise((ok, no) => { const tx = db.transaction(name, 'readwrite'); tx.objectStore(name).clear(); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
        }
        db.close();
      }
      localStorage.clear();
    }""")
    shown = force(session, "no-such-device", "Qwen/Qwen3.6-35B-A3B-Turbo")
    assert shown and shown[0] == "9", (shown, session.page.evaluate("window.__force"))
    assert "no longer has your keys" in shown[2] and "Add a device" in shown[2]
    _no_number_or_mode(shown[2])


# 10 locked, with the unlock button
def _locked_round(session, other):
    """A locked stub; the button must unlock it and the request must then be answered. `other` is a second saved device."""
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": other})
    a_id = [i for i in session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if i != "garage"][0]
    session.stub.locked = True
    if session.origin != "serve":
        session.stub.cors_classes["account"] = True             # the direct method needs CORS on the account class
    shown = force(session, a_id, "Qwen/Qwen3.6-35B-A3B-Turbo")
    assert shown and shown[0] == "10", shown
    assert "is locked" in shown[2] and "Unlock" in shown[2]
    _no_number_or_mode(shown[2])
    other_before = len(other.requests)
    session.page.click("#force-box #err-unlock")
    end = time.monotonic() + 30
    while time.monotonic() < end and not session.page.evaluate("window.__force.answeredAfterRetry"):
        session.page.wait_for_timeout(100)
    assert session.page.evaluate("window.__force.answeredAfterRetry") is True, session.page.evaluate("window.__force")
    assert session.stub.locked is False
    return other_before


def test_message_10_the_unlock_button_unlocks_then_the_request_is_answered(session, more_stubs):
    (other,) = more_stubs(1)
    before = _locked_round(session, other)
    assert session.page.locator("#force-box [data-error]").count() == 0


def test_the_unlock_click_sends_the_key_to_this_device_only(session, more_stubs):
    (other,) = more_stubs(1)
    other.locked = True                                         # also locked: it must still see nothing
    before = _locked_round(session, other)
    unlocks = [r for r in session.stub.requests if "/account/unlock_with_auth_key" in r["path"] and r["method"] == "POST"]
    assert len(unlocks) == 1, session.stub.requests
    assert other.requests == [] or len(other.requests) == before, other.requests
    assert not any("/account/" in r["path"] for r in other.requests), other.requests
    assert other.locked is True and other.last_auth is None


# every message puts device text in through textContent
def test_a_device_name_or_model_id_with_markup_is_shown_as_text(session):
    _ready(session)
    session.page.evaluate("""() => {
      const box = document.createElement('div'); box.id = 'markup-box'; document.getElementById('area').appendChild(box);
      const bad = '<img src=x onerror="window.__xss=1">';
      for (const id of [1, 3, 4, 5, 7, 8, 10]) ttwui.ui.errors.render(box, id, { device: bad, model: bad, unloaded: bad, limit: 10, next: 40, on: { retry() {}, unlock() {}, reload() {}, continue() {}, limit() {} } });
    }""")
    session.page.wait_for_timeout(300)
    assert session.page.locator("#markup-box img").count() == 0
    assert session.page.evaluate("window.__xss") is None
    assert "<img" in session.page.inner_text("#markup-box")


def test_no_message_names_a_mode_or_shows_a_status_code(session):
    _ready(session)
    text = session.page.evaluate("""() => { const box = document.createElement('div'); document.getElementById('area').appendChild(box);
      const all = []; for (let id = 1; id <= 10; id++) for (const v of Object.keys(ttwui.ui.errors.MESSAGES[id].variants))
        all.push(ttwui.ui.errors.render(box, id, { device: 'kitchen', model: 'm', unloaded: 'u', limit: 1200, next: 4800, on: { retry() {}, unlock() {}, reload() {}, continue() {}, limit() {}, erase() {} } }, v).textContent);
      return all.join('\\n'); }""")
    _no_number_or_mode(text)


def test_the_unlock_of_device_a_carries_the_key_of_a_and_no_other(session, more_stubs):
    """PR 14 review F-1 and CISO F7. Every device had the same fake key, so a test could not tell whose key went where."""
    (other,) = more_stubs(1)
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": other})
    a_id = [i for i in session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if i != "garage"][0]
    assert device_key("garage") != FAKE_KEY
    session.stub.locked = True
    other.locked = True
    if session.origin != "serve":
        session.stub.cors_classes["account"] = True
        other.cors_classes["account"] = True
    shown = force(session, a_id, "Qwen/Qwen3.6-35B-A3B-Turbo")
    assert shown and shown[0] == "10", shown
    session.page.click("#force-box #err-unlock")
    end = time.monotonic() + 30
    while time.monotonic() < end and not session.stub.unlock_keys:
        session.page.wait_for_timeout(100)
    session.page.wait_for_timeout(500)
    assert session.stub.unlock_keys == [FAKE_KEY], "device A got a key that is not its own"
    assert other.unlock_keys == [] and other.requests == [] or not any("/account/" in r["path"] for r in other.requests)
    assert session.stub.locked is False and other.locked is True


@pytest.mark.parametrize("status", [307, 308])
def test_a_redirect_from_the_unlock_route_does_not_carry_the_key_to_another_device(session, more_stubs, status):
    """CISO F6. A 307 or 308 keeps the method and the body. The key must stay with the device that was asked."""
    (other,) = more_stubs(1)
    session.goto()
    session.first_run()
    add_saved_devices(session, {"garage": other})
    a_id = [i for i in session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if i != "garage"][0]
    session.stub.locked = True
    other.locked = True
    session.stub.unlock_redirect = (status, "http://%s/api/v1/account/unlock_with_auth_key" % other.addr)
    for s in (session.stub, other):
        s.cors_classes["account"] = True
    shown = force(session, a_id, "Qwen/Qwen3.6-35B-A3B-Turbo")
    assert shown and shown[0] == "10", shown
    session.page.click("#force-box #err-unlock")
    end = time.monotonic() + 30
    while time.monotonic() < end and not session.stub.unlock_keys:
        session.page.wait_for_timeout(100)
    session.page.wait_for_timeout(1000)
    assert session.stub.unlock_keys == [FAKE_KEY]
    assert other.unlock_keys == [], "the key reached another device through a redirect"
    assert other.locked is True
