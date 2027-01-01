"""Task 22: the Devices menu. Two or more stub devices are saved; each test says what the stubs saw."""
from tests.page.conftest import add_saved_devices, chat_to

TURBO = "Qwen/Qwen3.6-35B-A3B-Turbo"


def _saved(session, more_stubs, extra=1, **kw):
    others = more_stubs(extra, **kw)
    session.goto()
    session.first_run()
    return others


def _open_menu(session):
    session.page.click("#top-devices")
    session.page.wait_for_selector("#dev-list", timeout=20000)


def _choose(session, device_id):
    session.page.check('label[data-device="%s"] input' % device_id)


def _target(session, model=None):
    return session.page.evaluate("(m) => ttwui.ui.devicesMenu.target(ttwui.app.session, m)", model)


def test_with_two_devices_saved_a_pinned_device_receives_the_next_request_and_the_other_receives_none(session, more_stubs):
    (b,) = _saved(session, more_stubs)
    a = session.stub
    add_saved_devices(session, {"garage": b})
    _open_menu(session)
    _choose(session, "garage")
    assert _target(session) == "garage"
    a_requests = len(a.requests)
    assert "answer:" in chat_to(session, _target(session))
    assert b.chat_models == [TURBO]                      # positive control: the pinned device got the request
    assert a.chat_models == [] and len(a.requests) == a_requests, "the other device got a request"
    # and the other way round: pin the first device
    first = [d for d in session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if d != "garage"][0]
    _choose(session, first)
    b_chats = list(b.chat_models)
    assert "answer:" in chat_to(session, _target(session))
    assert a.chat_models == [TURBO] and b.chat_models == b_chats


def test_a_pinned_device_that_is_down_shows_its_error_and_the_other_device_gets_no_request(session, more_stubs):
    (b,) = _saved(session, more_stubs)
    a = session.stub
    add_saved_devices(session, {"garage": b})
    _open_menu(session)
    _choose(session, "garage")
    b.stop()                                             # the pinned device goes down after it was pinned
    a_requests = len(a.requests)
    assert _target(session) == "garage", "a pinned device that is down must stay the target"
    kinds = chat_to(session, _target(session))
    assert any(k.startswith("error:") for k in kinds) or any(k.startswith("threw:") for k in kinds), kinds
    assert not any(k.startswith("answer:") for k in kinds)
    assert a.chat_models == [] and len(a.requests) == a_requests, "the request went to another device"


def test_states_read_ready_loading_locked_and_not_reachable_from_the_stub(session, more_stubs):
    loading, locked, gone = _saved(session, more_stubs, extra=3)
    loading.loading = [TURBO]
    locked.locked = True
    gone.stop()
    add_saved_devices(session, {"garage": loading, "attic": locked, "cellar": gone})
    _open_menu(session)
    p = session.page
    first = [d for d in p.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))") if d not in ("garage", "attic", "cellar")][0]
    want = {first: "Ready", "garage": "Loading a model", "attic": "Locked", "cellar": "Not reachable"}
    for dev, text in want.items():
        assert p.inner_text('label[data-device="%s"] .dev-state' % dev) == text, dev
    # a device that cannot be reached cannot be chosen, and nothing in the list names a mode
    assert p.is_disabled('label[data-device="cellar"] input')
    body = p.inner_text("body").lower()
    assert "static mode" not in body and "server mode" not in body
    # Best available is the first choice and the default
    assert p.is_checked('label[data-device="best"] input')


def test_best_available_prefers_the_device_that_has_the_model_loaded(session, more_stubs):
    (b,) = _saved(session, more_stubs)
    b.running.append("big/model-x")
    add_saved_devices(session, {"garage": b})
    assert _target(session, "big/model-x") == "garage"
    ids = session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l.map(d => d.id))")
    assert _target(session, TURBO) == ids[0], "both have it loaded: the first saved wins"


def test_with_one_device_the_list_does_not_show(session):
    session.goto()
    session.first_run()
    session.page.click("#top-devices")
    session.page.wait_for_selector("#dev-manage", timeout=20000)
    assert session.page.locator("#dev-list").count() == 0
    assert "Ready" in session.page.inner_text("#dev-single")
