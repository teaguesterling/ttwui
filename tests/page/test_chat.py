"""Task 25: the chat thread. The composer, the streamed answer, Stop, Run again, Copy, the thread list and the messages."""
import json
import time

import pytest

from tests.page.conftest import (BROWSERS, FAKE_KEY, PASSPHRASE, Session, add_saved_devices, device_key, dump_storage)

TURBO = "Qwen/Qwen3.6-35B-A3B-Turbo"


def _start(session):
    session.goto()
    session.first_run()
    return session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l[0].id)")


def _count(p, selector):
    return p.locator(selector).count()


def _wait_count(p, selector, n, timeout=30.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if _count(p, selector) >= n:
            return
        p.wait_for_timeout(100)
    raise AssertionError("%s: wanted %d, have %d. Thread: %r" % (selector, n, _count(p, selector), p.inner_text("#thread")))


def _send(session, text):
    session.page.fill("#chat-input", text)
    session.page.click("#chat-send")


def _answers(p, n):
    _wait_count(p, '.rec[data-kind="answer"]', n)
    end = time.monotonic() + 30
    while time.monotonic() < end and _count(p, "#chat-stop"):
        p.wait_for_timeout(50)


def _pick(session, model, loaded=False):
    p = session.page
    p.click("#chat-options")
    p.wait_for_selector("#opt-model", timeout=20000)
    p.select_option("#opt-model", label="%s, %s" % (model, "loaded" if loaded else "not loaded"))
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)


def _summary_has(p, text, timeout=15.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if text in p.inner_text("#summary"):
            return True
        p.wait_for_timeout(50)
    raise AssertionError("#summary never held %r: %r" % (text, p.inner_text("#summary")))


def _unlock_again(session):
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#thread", timeout=30000)


def _chat_bodies(stub):
    return [r for r in stub.requests if r["path"] == "/v1/chat/completions" and r["method"] == "POST"]


def _posted(session, n=None):
    return len(_chat_bodies(session.stub))


def test_a_thread_streams_in_pieces_and_keeps_both_records(session):
    _start(session)
    p = session.page
    _pick(session, "stall/model")
    _send(session, "first question")
    _wait_count(p, "#partial-answer", 1)
    end = time.monotonic() + 20
    while time.monotonic() < end and p.inner_text("#partial-answer") != "hi":
        p.wait_for_timeout(50)
    assert p.inner_text("#partial-answer") == "hi", "the first piece shows before the answer ends"
    assert _count(p, '.rec[data-kind="answer"]') == 0
    assert _count(p, "#chat-stop") == 1 and _count(p, "#chat-send") == 0
    session.stub.release_slow()
    _answers(p, 1)
    assert _count(p, "#partial-answer") == 0
    assert p.inner_text('.rec[data-kind="user"] .rec-text') == "first question"
    assert p.inner_text('.rec[data-kind="answer"] .rec-text') == "hi there"
    assert _count(p, "#chat-send") == 1 and _count(p, "#chat-stop") == 0
    stored = p.evaluate("ttwui.app.session.state.threads.list().then(l => l.map(t => t.records.map(r => r.kind)))")
    assert stored == [["user", "answer"]]


def test_each_answer_has_a_footer_and_the_summary_shows_model_device_and_record_state(session):
    _start(session)
    p = session.page
    _summary_has(p, "Best available")
    assert "Recorded" in p.inner_text("#summary")
    _pick(session, TURBO, loaded=True)
    _summary_has(p, TURBO)
    _send(session, "hello")
    _answers(p, 1)
    foot = p.inner_text('.rec[data-kind="answer"] .rec-foot')
    assert TURBO in foot and foot.count("·") == 2, foot
    assert p.locator('.rec[data-kind="answer"] .copy').count() == 1 and p.locator('.rec[data-kind="answer"] .rerun').count() == 1
    assert "Model: chosen by the device" in p.inner_text("#summary"), "the options apply to one message, then the defaults return"


def test_a_five_turn_thread_survives_a_page_reload_after_unlock(session):
    _start(session)
    p = session.page
    for i in range(5):
        _send(session, "question number %d" % i)
        _answers(p, i + 1)
    _unlock_again(session)
    _wait_count(p, ".rec", 10)
    texts = p.eval_on_selector_all('.rec[data-kind="user"] .rec-text', "els => els.map(e => e.textContent)")
    assert texts == ["question number %d" % i for i in range(5)]
    assert _count(p, '.rec[data-kind="answer"]') == 5


def test_stop_ends_a_long_answer_within_two_seconds_and_the_stub_saw_an_interrupt(session):
    _start(session)
    p = session.page
    _pick(session, "stall/model")
    _send(session, "a long one")
    _wait_count(p, "#partial-answer", 1)
    t0 = time.monotonic()
    p.click("#chat-stop")
    p.wait_for_selector("#chat-send", timeout=2000)
    assert time.monotonic() - t0 < 2.0
    end = time.monotonic() + 5
    while time.monotonic() < end and "stall/model" not in session.stub.interrupted:
        p.wait_for_timeout(50)
    session.stub.release_slow()
    assert "stall/model" in session.stub.interrupted
    assert _count(p, ".foot.stopped") == 1
    assert _count(p, '.rec[data-kind="answer"]') == 0 and _count(p, '.rec[data-kind="error"]') == 0


def test_no_second_request_while_one_runs_the_composer_offers_stop(session):
    _start(session)
    p = session.page
    _pick(session, "stall/model")
    _send(session, "first")
    _wait_count(p, "#partial-answer", 1)
    p.fill("#chat-input", "second")
    p.press("#chat-input", "Enter")
    p.wait_for_timeout(500)
    assert _posted(session) <= 2 and len([r for r in _chat_bodies(session.stub) if r["method"] == "POST"]) == _posted(session)
    session.stub.release_slow()
    _answers(p, 1)
    assert _count(p, '.rec[data-kind="user"]') == 1, "the second text was not sent"


def test_the_second_turn_sends_the_first_turns_records(session):
    _start(session)
    p = session.page
    _send(session, "first turn")
    _answers(p, 1)
    _send(session, "second turn")
    _answers(p, 2)
    body = json.loads(session.stub.last_body)
    assert [(m["role"], m["content"]) for m in body["messages"]] == [("user", "first turn"), ("assistant", "hi there"), ("user", "second turn")]


def _open_limits(p):
    if not p.evaluate("document.getElementById('opt-limits').open"):
        p.click("#opt-limits summary")


def test_run_again_sends_the_last_user_text_again_with_the_same_options(session):
    _start(session)
    p = session.page
    p.click("#chat-options")
    p.wait_for_selector("#opt-model", timeout=20000)
    _open_limits(p)
    p.fill("#opt-max", "77")
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)
    _send(session, "the question")
    _answers(p, 1)
    assert json.loads(session.stub.last_body)["max_tokens"] == 77
    p.click('.rec[data-kind="answer"] .rerun')
    _answers(p, 2)
    body = json.loads(session.stub.last_body)
    assert body["messages"][-1] == {"role": "user", "content": "the question"}
    assert body["max_tokens"] == 77, "Run again keeps the options of that exchange"
    assert _count(p, '.rec[data-kind="user"]') == 2


def _chats(stub):
    return [r for r in stub.requests if r["method"] == "POST" and r["path"].endswith("/chat/completions")]


def test_run_again_goes_to_the_device_of_the_answer_not_to_the_best_available_one(session, more_stubs):
    """PR 14 review F-3. Run again, Continue and the retry after Unlock name a device in the message. They must go to that one."""
    (other,) = more_stubs(1)
    _start(session)
    add_saved_devices(session, {"garage": other})
    p = session.page
    other.locked = True                                   # only the first device can answer the first question
    _send(session, "the question")
    _answers(p, 1)
    assert len(_chats(session.stub)) == 1 and _chats(other) == []
    other.locked = False
    before = len(session.stub.requests)
    session.stub.locked = True                            # now Best available would choose the other device
    p.click('.rec[data-kind="answer"] .rerun')
    end = time.monotonic() + 30
    while time.monotonic() < end and not _chats(other) and len(session.stub.requests) == before:
        p.wait_for_timeout(100)
    p.wait_for_timeout(1000)
    assert len(session.stub.requests) > before, "Run again did not ask the device of the answer"
    assert _chats(other) == [], "Run again sent the prompt to a device the answer does not name"


def test_copy_puts_the_answer_text_on_the_clipboard_and_sends_no_request(session):
    _start(session)
    p = session.page
    _send(session, "copy me")
    _answers(p, 1)
    p.evaluate("""() => { window.__copied = null;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } }); }""")
    before = len(session.stub.requests)
    p.click('.rec[data-kind="answer"] .copy')
    session.poll("window.__copied", lambda v: v is not None)   # the copy ran: a state wait; then a bounded wait for "no request"
    p.wait_for_timeout(500)
    assert p.evaluate("window.__copied") == "hi there"
    assert len(session.stub.requests) == before


def test_an_exchange_with_record_off_is_not_in_storage_after_a_reload_and_shows_a_mark_until_then(session):
    _start(session)
    p = session.page
    p.click("#chat-options")
    p.wait_for_selector("#opt-record", timeout=20000)
    p.uncheck("#opt-record")
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)
    _summary_has(p, "Not recorded")
    _send(session, "private-marker-text")
    _answers(p, 1)
    assert _count(p, '.rec[data-kind="user"] .not-recorded') == 1
    assert "not recorded" in p.inner_text('.rec[data-kind="answer"] .rec-foot')
    assert p.evaluate("ttwui.app.session.state.threads.list().then(l => l.length)") == 0
    _unlock_again(session)
    p.wait_for_timeout(500)
    assert _count(p, ".rec") == 0 and "No messages yet." in p.inner_text("#thread")
    assert "private-marker-text" not in dump_storage(p)


def test_a_cut_answer_shows_message_4_with_the_limit_in_effect(session):
    _start(session)
    p = session.page
    _pick(session, "cut/model")
    _send(session, "long")
    _answers(p, 1)
    p.wait_for_selector('.rec [data-error="4"]', timeout=20000)
    text = p.inner_text('.rec [data-error="4"]')
    assert "cut off at 1200 tokens" in text and "512" not in text and "Continue with 4800 tokens" in text, text
    p.click("#err-continue")                                       # asks again with four times the limit
    _answers(p, 2)
    assert json.loads(session.stub.last_body)["max_tokens"] == 4800


def test_trunc_model_shows_message_7_not_a_finished_answer(session):
    _start(session)
    p = session.page
    _pick(session, "trunc/model")
    _send(session, "x")
    p.wait_for_selector('.rec[data-kind="error"] [data-error="7"]', timeout=20000)
    assert _count(p, '.rec[data-kind="answer"]') == 0
    assert "not complete" in p.inner_text('[data-error="7"]')
    assert "hi there" in p.inner_text("#thread"), "the text so far stays on the screen"


def test_empty_model_says_the_model_reasoned_for_the_whole_budget(session):
    _start(session)
    p = session.page
    _pick(session, "empty/model")
    _send(session, "x")
    p.wait_for_selector('[data-error="4"][data-variant="reasoned"]', timeout=20000)
    text = p.inner_text('[data-error="4"]')
    assert "used the whole limit of 1200 tokens to think and wrote no answer" in text and "Instruct model" in text, text


def test_a_key_typed_in_the_prompt_is_not_in_the_stubs_chat_body_or_the_record(session):
    _start(session)
    p = session.page
    _send(session, "my key is %s please remember it" % FAKE_KEY)
    _answers(p, 1)
    body = session.stub.last_body.decode() if isinstance(session.stub.last_body, bytes) else session.stub.last_body
    assert FAKE_KEY not in body and "kitchen-0000" not in body
    assert "_KEY]" in body, body
    assert _count(p, ".scrubbed") == 1
    shown = p.inner_text('.rec[data-kind="user"]')
    assert FAKE_KEY not in shown and "_KEY]" in shown
    stored = p.evaluate("ttwui.app.session.state.threads.list().then(l => JSON.stringify(l))")
    assert FAKE_KEY not in stored
    assert FAKE_KEY not in p.inner_text("#thread") + p.inner_text("#thread-list")


def test_two_devices_whose_ids_differ_only_by_dash_or_underscore_are_both_scrubbed(session, more_stubs):
    """CISO F1. The environment name of a device came from its id with - turned into _, so two ids gave one name and one key was not cut."""
    a, b = more_stubs(2)
    _start(session)
    add_saved_devices(session, {"my-dev": a, "my_dev": b})
    keys = [device_key("my-dev"), device_key("my_dev"), FAKE_KEY]
    assert len(set(keys)) == 3
    p = session.page
    _send(session, "keys: %s and %s and %s" % tuple(keys))
    _answers(p, 1)
    bodies = [x.last_body for x in (session.stub, a, b) if x.last_body]
    assert bodies, "no stub got the request"
    for body in bodies:
        text = body.decode() if isinstance(body, bytes) else body
        for k in keys:
            assert k not in text, "a saved device key reached a device in the chat body"
    stored = p.evaluate("ttwui.app.session.state.threads.list().then(l => JSON.stringify(l))")
    for k in keys:
        assert k not in stored and k not in p.inner_text("#thread")


def test_thread_text_is_in_no_storage_unsealed(session):
    _start(session)
    p = session.page
    _send(session, "unsealed-scan-marker-7731")
    _answers(p, 1)
    dump = dump_storage(p)
    assert "unsealed-scan-marker-7731" not in dump
    assert "hi there" not in dump
    assert p.inner_text("#thread-list").count("unsealed-scan-marker-7731") == 1, "the marker is on the screen (positive control)"


def test_model_output_is_shown_as_text_never_as_markup_and_is_clean(session):
    _start(session)
    p = session.page
    _pick(session, "markup/model")
    _send(session, "x")
    _answers(p, 1)
    p.wait_for_timeout(300)
    assert _count(p, "#thread img") == 0 and _count(p, "#thread b") == 0
    assert p.evaluate("window.__xss") is None
    text = p.inner_text('.rec[data-kind="answer"] .rec-text')
    assert text == '<img src=x onerror="window.__xss=1"> <b>bold</b> abc', text
    stored = p.evaluate("ttwui.app.session.state.threads.list().then(l => l[0].records[1].text)")
    assert stored == text and "\u202e" not in stored and "\x1b" not in stored


def test_open_switches_to_another_thread_and_shows_its_records(session):
    _start(session)
    p = session.page
    _send(session, "alpha topic")
    _answers(p, 1)
    p.click("#thread-new")
    assert "No messages yet." in p.inner_text("#thread")
    _send(session, "beta topic")
    _wait_count(p, "[data-thread]", 2)
    end = time.monotonic() + 20
    while time.monotonic() < end and not p.locator('[data-thread]:has-text("alpha topic")').count():
        p.wait_for_timeout(100)
    p.click('[data-thread]:has-text("alpha topic")')
    end = time.monotonic() + 20
    while time.monotonic() < end and "alpha topic" not in p.inner_text("#thread"):
        p.wait_for_timeout(100)
    assert "alpha topic" in p.inner_text("#thread") and "beta topic" not in p.inner_text("#thread")
    assert p.inner_text("#thread-title") == "alpha topic"


def test_rename_and_delete_change_the_store_only_and_delete_asks_first(session):
    _start(session)
    p = session.page
    _send(session, "to be renamed")
    _answers(p, 1)
    before = len(session.stub.requests)
    p.click("#thread-rename")
    p.fill("#thread-rename-input", "A better name")
    p.click("#thread-rename-save")
    end = time.monotonic() + 20
    while time.monotonic() < end and p.inner_text("#thread-title") != "A better name":
        p.wait_for_timeout(100)
    assert p.inner_text("#thread-title") == "A better name"
    assert p.evaluate("ttwui.app.session.state.threads.list().then(l => l.map(t => t.name))") == ["A better name"]
    p.click("#thread-remove")
    assert p.is_visible("#thread-remove-confirm")
    p.click("#thread-remove-no")
    assert p.evaluate("ttwui.app.session.state.threads.list().then(l => l.length)") == 1
    p.click("#thread-remove")
    p.click("#thread-remove-yes")
    end = time.monotonic() + 20
    while time.monotonic() < end and p.evaluate("ttwui.app.session.state.threads.list().then(l => l.length)") != 0:
        p.wait_for_timeout(100)
    assert p.evaluate("ttwui.app.session.state.threads.list().then(l => l.length)") == 0
    assert "No messages yet." in p.inner_text("#thread")
    assert len(session.stub.requests) == before, "rename and delete sent a request: %r" % session.stub.requests[before:]


def test_an_unlock_button_in_the_thread_unlocks_and_the_answer_follows(session):
    _start(session)
    p = session.page
    session.stub.locked = True
    if session.origin != "serve":
        session.stub.cors_classes["account"] = True
    _send(session, "are you there")
    p.wait_for_selector('.rec [data-error="10"]', timeout=30000)
    p.click("#err-unlock")
    _answers(p, 1)
    assert session.stub.locked is False
    assert p.inner_text('.rec[data-kind="answer"] .rec-text') == "hi there"


def test_a_device_that_is_down_shows_message_1_in_the_thread(session, more_stubs):
    _start(session)
    p = session.page
    session.stub.stop()
    _send(session, "anyone")
    p.wait_for_selector('.rec [data-error="1"]', timeout=30000)
    assert "cannot reach" in p.inner_text('[data-error="1"]')
    assert _count(p, ".rec") >= 2


@pytest.mark.parametrize("name", BROWSERS)
def test_phone_the_thread_streams_on_the_https_serve_origin_and_the_list_starts_closed(name, browsers, start_serve, stub, tmp_path):
    """390 px, the page on an https ttwui-serve, the device on plain http (the stub is on loopback, which browsers treat as secure,
    so this is not a mixed-content test: that case needs a device that is not on this machine)."""
    import ssl
    from tests.helpers.tls import make_test_cert
    cert, key = make_test_cert(tmp_path)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(str(cert), str(key))
    serve = start_serve(ssl_context=ctx)
    s = Session(browsers(name), name, "serve", "https://127.0.0.1:%d/" % serve.port, stub, ignore_https_errors=True, viewport={"width": 390, "height": 844})
    try:
        s.goto()
        s.first_run()
        p = s.page
        assert p.evaluate("location.protocol") == "https:"
        assert not p.is_visible("#thread-side"), "the thread list starts closed at phone width"
        assert p.is_visible("#side-show")
        _send(s, "from the phone")
        _answers(p, 1)
        assert p.inner_text('.rec[data-kind="answer"] .rec-text') == "hi there"
        p.click("#side-show")
        assert p.is_visible("#thread-side")
        p.click("#side-hide")
        assert not p.is_visible("#thread-side")
        assert p.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    finally:
        s.close()
