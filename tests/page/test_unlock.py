import re

from tests.page.conftest import FAKE_KEY, PASSPHRASE, dump_storage, whole_page_text


def _reload_to_unlock(s):
    s.page.reload()
    s.page.wait_for_selector("#un-pass")


def _unlock(s, passphrase=PASSPHRASE):
    s.page.fill("#un-pass", passphrase)
    s.page.click("#un-go")


def test_a_reload_asks_for_the_passphrase_and_the_right_one_opens_the_last_thread(session):
    session.goto()
    session.first_run()
    _reload_to_unlock(session)
    assert session.page.locator("#thread").count() == 0
    _unlock(session)
    session.page.wait_for_selector("#thread", timeout=30000)
    assert session.page.input_value("#un-pass") if session.page.locator("#un-pass").count() else True


def test_the_typed_passphrase_is_cleared_from_the_field_after_unlock_and_after_a_failed_try(session):
    session.goto()
    session.first_run()
    _reload_to_unlock(session)
    _unlock(session, "wrong-passphrase-1")
    session.page.wait_for_selector("#un-error:not([hidden])", timeout=30000)
    assert session.page.input_value("#un-pass") == ""
    assert "wrong-passphrase-1" not in whole_page_text(session.page)


def test_a_wrong_passphrase_shows_the_message_and_the_erase_button(session):
    session.goto()
    session.first_run()
    _reload_to_unlock(session)
    _unlock(session, "wrong-passphrase-1")
    session.page.wait_for_selector("#un-error:not([hidden])", timeout=30000)
    assert "did not open your keys" in session.page.inner_text("#un-error")
    assert session.page.is_visible("#un-erase")
    assert session.page.locator("#thread").count() == 0
    # Try again with the right one
    _unlock(session)
    session.page.wait_for_selector("#thread", timeout=30000)


def test_the_unlock_text_does_not_say_the_threads_stay_and_promises_no_lockout(session):
    session.goto()
    session.first_run()
    _reload_to_unlock(session)
    text = session.page.inner_text("body").lower()
    assert "threads are kept" not in text and "threads stay" not in text and "your threads are" not in text
    assert "threads are lost" in text
    assert not re.search(r"attempt|locked out|lockout|too many tries|wait \d", text), text


def test_erase_asks_a_confirm_first_and_no_leaves_the_store_untouched(session):
    session.goto()
    session.first_run()
    _reload_to_unlock(session)
    before = dump_storage(session.page)
    session.page.click("#un-erase")
    assert session.page.is_visible("#un-confirm")
    assert "cannot be undone" in session.page.inner_text("#un-confirm")
    session.page.click("#un-erase-no")
    assert not session.page.is_visible("#un-confirm")
    assert dump_storage(session.page) == before
    _reload_to_unlock(session)
    _unlock(session)
    session.page.wait_for_selector("#thread", timeout=30000)


def test_yes_removes_everything_and_goes_to_first_run_and_the_old_passphrase_opens_nothing(session):
    session.goto()
    session.first_run()
    _reload_to_unlock(session)
    session.page.click("#un-erase")
    session.page.click("#un-erase-yes")
    session.page.wait_for_selector("#fr-address", timeout=30000)
    assert session.page.url.endswith("#first-run")
    assert FAKE_KEY not in dump_storage(session.page)
    # a new set-up with another passphrase; the old one does not open it
    session.first_run(passphrase="mulberry-other")
    _reload_to_unlock(session)
    _unlock(session)                       # the old passphrase
    session.page.wait_for_selector("#un-error:not([hidden])", timeout=30000)
    assert session.page.locator("#thread").count() == 0


def test_the_page_locks_after_lockMinutes_without_use(session):
    session.page.clock.install()
    session.goto()
    session.first_run()
    session.page.clock.run_for("16:00")      # the default lock time is 15 minutes
    session.page.wait_for_selector("#un-pass", timeout=10000)
    assert session.page.locator("#thread").count() == 0
    _unlock(session)
    session.page.wait_for_selector("#thread", timeout=30000)


def test_a_store_opened_by_first_run_locks_again_when_the_connection_test_fails_and_nobody_comes_back(session):
    session.page.clock.install()
    session.goto()
    p = session.page
    p.fill("#fr-address", session.device_url)
    p.fill("#fr-key", "test-key-wrong-0000")
    p.fill("#fr-pass", PASSPHRASE)
    p.click("#fr-save")
    session.wait_result()
    assert "did not accept the key" in p.inner_text("#fr-result")
    p.clock.run_for("16:00")
    p.wait_for_selector("#un-pass", timeout=10000)
    assert p.locator("#fr-key").count() == 0


def test_a_lock_that_lands_before_the_lock_time_read_returns_raises_no_unhandled_rejection(session):
    # lockLater reads the lockMinutes setting. If the store is locked before that read answers, the read rejects;
    # the page must catch it (an unhandled rejection is a silent failure of the lock timer).
    session.page.add_init_script(
        "window.__unhandled=[];window.addEventListener('unhandledrejection',e=>window.__unhandled.push(String(e.reason&&e.reason.message)));")
    session.goto()
    session.first_run()
    _reload_to_unlock(session)
    session.page.evaluate("""() => {
      const open = ttwui.state.store.openState;
      ttwui.state.store.openState = async function () {
        const st = await open.apply(this, arguments);
        const get = st.settings.get;
        st.settings.get = function (name) { if (name === 'lockMinutes') return Promise.reject(new Error('locked before the read')); return get.apply(this, arguments); };
        return st;
      };
    }""")
    _unlock(session)
    session.page.wait_for_selector("#thread", timeout=30000)
    session.page.wait_for_timeout(1000)   # a bounded wait: "no unhandled rejection" has no event to wait for
    assert session.page.evaluate("window.__unhandled") == []
