"""Task 24: Confirm a load (UI design, Confirm a load; layout ConfirmLoad.html)."""

from tests.page.conftest import start_force, wait_force
from tests.stub_device import GEMMA

BIG = "big/model-x"          # the stub says it needs room: it would unload GEMMA


def _ready(session):
    session.goto()
    session.first_run()
    return session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l[0].id)")


def _starts(stub):
    return [r for r in stub.requests if "/start" in r["path"] and r["method"] == "POST"]


def _wait_sheet(page, timeout=20.0):
    page.wait_for_selector("#confirm-load", timeout=timeout * 1000)


def _no_sheet_for(session, seconds=1.5):
    session.page.wait_for_timeout(int(seconds * 1000))   # a bounded wait: "no sheet" has no event to wait for
    return session.page.locator("#confirm-load").count() == 0


def test_the_sheet_names_the_model_that_would_be_unloaded_then_the_answer_follows(session):
    dev = _ready(session)
    start_force(session, dev, BIG)
    _wait_sheet(session.page)
    text = session.page.inner_text("#confirm-load")
    assert GEMMA in text, text                                     # names the model the device will unload
    assert BIG in text
    assert _starts(session.stub) == [], "nothing is sent before the yes"
    assert session.page.locator("#cl-yes").inner_text() == "Unload %s and load %s" % (GEMMA, BIG)
    session.page.click("#cl-yes")
    assert wait_force(session) is None                              # no error: the answer came
    kinds = session.page.evaluate("window.__force.kinds")
    assert kinds[-1] == "answer:" and kinds[0] == "user:", kinds
    assert len(_starts(session.stub)) == 1
    assert session.page.locator("#confirm-load").count() == 0, "the sheet is taken away when the answer begins"


def test_a_model_that_fits_shows_the_sheet_only_when_the_setting_says_always(session):
    dev = _ready(session)
    st = "ttwui.app.session.state.settings"
    # unload (the default): GEMMA fits, so no sheet and the load goes ahead
    start_force(session, dev, GEMMA)
    assert wait_force(session) is None
    assert session.page.locator("#confirm-load").count() == 0
    assert len(_starts(session.stub)) == 1
    # a model the device has to make room for still asks under "unload"
    session.stub.running = ["Qwen/Qwen3.6-35B-A3B-Turbo"]
    start_force(session, dev, BIG)
    _wait_sheet(session.page)
    session.page.click("#cl-cancel")
    wait_force(session)
    # always: every load asks, GEMMA too
    session.page.evaluate(st + ".set('askBeforeModelChange', 'always')")
    session.stub.running = ["Qwen/Qwen3.6-35B-A3B-Turbo"]
    before = len(_starts(session.stub))
    start_force(session, dev, GEMMA)
    _wait_sheet(session.page)
    assert "unload" not in session.page.inner_text("#cl-title").lower()         # it fits: the sheet says load, not unload
    assert len(_starts(session.stub)) == before
    session.page.click("#cl-yes")
    assert wait_force(session) is None
    assert len(_starts(session.stub)) == before + 1


def test_cancel_sends_no_start(session):
    dev = _ready(session)
    start_force(session, dev, BIG)
    _wait_sheet(session.page)
    session.page.click("#cl-cancel")
    assert wait_force(session) is None                              # a declined load is not an error message
    assert _starts(session.stub) == [], session.stub.requests
    assert session.page.locator("#confirm-load").count() == 0
    assert "chat" not in " ".join(r["path"] for r in session.stub.requests if r["method"] == "POST"), "no chat request after a No"


def test_declining_with_escape_sends_no_start(session):
    dev = _ready(session)
    start_force(session, dev, BIG)
    _wait_sheet(session.page)
    session.page.keyboard.press("Escape")
    assert wait_force(session) is None
    assert _starts(session.stub) == [], session.stub.requests


def test_the_progress_shows_on_the_sheet(session):
    dev = _ready(session)
    start_force(session, dev, BIG)
    _wait_sheet(session.page)
    # the sheet's own progress call, as ensureLoaded makes it from each event of start/stream
    session.page.evaluate("""() => { const s = document.getElementById('confirm-load'); window.__t = s; }""")
    session.page.click("#cl-yes")
    wait_force(session)
    # the stub's load is quick: read the function itself, which the run called three times (0, 50 and 100)
    shown = session.page.evaluate("""() => { const host = document.createElement('div'); document.body.appendChild(host);
      const sheet = ttwui.ui.confirmLoad.make(host, {});
      sheet.confirm('n', { model: 'm1', device: 'kitchen', unload: null });
      sheet.progress({ progress: 50 });
      const t = host.querySelector('#cl-progress').textContent; sheet.finish(); return t; }""")
    assert shown == "Loading m1 50%", shown


def test_sheet_text_from_a_device_is_text_not_markup(session):
    _ready(session)
    session.page.evaluate("""() => { const host = document.createElement('div'); host.id = 'mk'; document.getElementById('area').appendChild(host);
      const bad = '<img src=x onerror="window.__xss=1">';
      ttwui.ui.confirmLoad.make(host, {}).confirm(bad, { model: bad, device: bad, unload: bad }); }""")
    session.page.wait_for_timeout(300)   # a settle: a bad image would fire its handler within this
    assert session.page.locator("#mk img").count() == 0
    assert session.page.evaluate("window.__xss") is None
    assert "<img" in session.page.inner_text("#confirm-load")
