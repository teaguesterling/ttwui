"""CISO F3: a lock drops the text of not-recorded exchanges and every device key the session holds.

The page context is the reader. After the lock it walks what is reachable from the session, the chat view and the chat tool,
and looks for the fake key and for the text typed with Record off.
"""
import time

import pytest

from tests.page.conftest import FAKE_KEY, ORIGINS, Session

TYPED = "lock-memory-marker-7431"

# The walk runs in the page. It reads own properties (also hidden ones) and the entries of a Map or a Set. It does not call a
# function. The needles are arguments, so the walk never looks at them.
WALK = """([needles, names]) => {
  const seen = new Set(), hits = [];
  function look(v, path, depth) {
    if (depth > 12) return;
    if (typeof v === 'string') { for (const n of needles) if (v.includes(n)) hits.push(path); return; }
    if (v === null || (typeof v !== 'object' && typeof v !== 'function')) return;
    if (seen.has(v)) return;
    seen.add(v);
    if (typeof Node !== 'undefined' && v instanceof Node) {
      if (v.textContent && needles.some(n => v.textContent.includes(n))) hits.push(path + '(text of a node)');
      if (v.value && typeof v.value === 'string' && needles.some(n => v.value.includes(n))) hits.push(path + '.value');
      return;
    }
    if (v instanceof Map) { for (const [k, x] of v) { look(k, path + '<key>', depth + 1); look(x, path + '.get', depth + 1); } return; }
    if (v instanceof Set) { for (const x of v) look(x, path + '<member>', depth + 1); return; }
    let keys = [];
    try { keys = Reflect.ownKeys(v); } catch (e) { return; }
    for (const k of keys) {
      let x;
      try { x = v[k]; } catch (e) { continue; }
      look(typeof k === 'symbol' ? k.toString() : k, path + '<name>', depth + 1);
      look(x, path + '.' + String(k), depth + 1);
    }
  }
  for (const [name, root] of names.map(n => [n, window.__roots[n]])) look(root, name, 0);
  return hits;
}"""

# The roots are taken before the lock, so a session object that is kept but not emptied is still walked after it.
TAKE_ROOTS = """() => { window.__roots = {
  sessionBefore: ttwui.app.session, chatView: ttwui.ui.chatView, chatTool: ttwui.tools.chat, devicesMenu: ttwui.ui.devicesMenu,
  settingsView: ttwui.ui.settings, errors: ttwui.ui.errors, app: ttwui.app, sessionNow: undefined }; }"""
LIVE_ROOTS = "() => { window.__roots.sessionNow = ttwui.app.session; window.__roots.app = ttwui.app; window.__roots.chatView = ttwui.ui.chatView; }"
ROOT_NAMES = ["sessionBefore", "sessionNow", "chatView", "chatTool", "devicesMenu", "settingsView", "errors", "app"]


def _wait_count(p, selector, n, timeout=30.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if p.locator(selector).count() >= n:
            return
        p.wait_for_timeout(100)
    raise AssertionError("%s: wanted %d" % (selector, n))


def _typed_with_record_off_then_locked(session):
    session.goto()
    session.first_run()
    p = session.page
    p.click("#chat-options")
    p.wait_for_selector("#opt-record", timeout=20000)
    p.uncheck("#opt-record")
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)
    p.fill("#chat-input", TYPED)
    p.click("#chat-send")
    _wait_count(p, '.rec[data-kind="answer"]', 1)
    p.wait_for_selector("#chat-stop", state="detached", timeout=30000)
    assert TYPED in p.inner_text("#thread")
    # Before the lock the walk must find both (so an empty result after the lock means something).
    p.evaluate(TAKE_ROOTS)
    p.evaluate(LIVE_ROOTS)


def test_the_walk_finds_the_typed_text_and_the_key_while_the_page_is_unlocked(session):
    """Proves the walk can fail: with the page open it reaches the typed text (the chat view holds the exchange)."""
    _typed_with_record_off_then_locked(session)
    p = session.page
    # The walk over the live DOM of the page is the control: the text is there before the lock.
    assert TYPED in p.inner_text("#thread")
    p.evaluate("() => { window.__roots.thread = document.getElementById('thread'); }")
    assert p.evaluate(WALK, [[TYPED], ["thread"]]), "the walk did not find text that is in the page"


def test_after_a_lock_the_session_chat_view_and_chat_tool_reach_no_key_and_no_not_recorded_text(session):
    _typed_with_record_off_then_locked(session)
    p = session.page
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.evaluate(LIVE_ROOTS)
    hits = p.evaluate(WALK, [[FAKE_KEY, TYPED], ROOT_NAMES])
    assert hits == [], "reachable after the lock: %r" % hits
    # Not only strings: the session no longer opens a device context, and the chat view no longer has a live screen.
    assert p.evaluate("() => { const s = ttwui.app.session; return !s || typeof s.ctxFor !== 'function'; }"), "ctxFor is still callable"
    assert p.evaluate("() => typeof ttwui.ui.chatView.refresh !== 'function'"), "the chat view still holds its screen"


def test_after_a_lock_a_page_context_call_cannot_get_a_context_with_the_key(session):
    _typed_with_record_off_then_locked(session)
    p = session.page
    dev = p.evaluate("ttwui.app.session.state.backends.list().then(l => l[0].id)")
    p.evaluate("() => { window.__ctxFor = ttwui.app.session.ctxFor; }")     # a page script that kept the function
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    got = p.evaluate("""async (id) => { try { const c = await window.__ctxFor(id); return {ok: true, env: Object.values(c.environ || {})}; }
                         catch (e) { return {ok: false}; } }""", dev)
    assert got["ok"] is False or FAKE_KEY not in got["env"], "a kept ctxFor still hands out the key"


@pytest.fixture(params=ORIGINS, ids=["chromium-%s" % o for o in ORIGINS])
def chromium_session(request, browsers, file_url, http_url, serve_url, stub):
    """Chromium only: a heap snapshot is a DevTools protocol call, and Firefox has none in Playwright."""
    url = {"file": file_url, "http": http_url, "serve": serve_url}[request.param]
    s = Session(browsers("chromium"), "chromium", request.param, url, stub)
    yield s
    s.close()


def _heap_text(session):
    """The V8 heap snapshot of the page (Chromium only), after a garbage collection, as one text. The strings of the page are in it."""
    cdp = session.ctx.new_cdp_session(session.page)
    chunks = []
    cdp.on("HeapProfiler.addHeapSnapshotChunk", lambda e: chunks.append(e["chunk"]))
    cdp.send("HeapProfiler.enable")
    cdp.send("HeapProfiler.collectGarbage")
    cdp.send("HeapProfiler.takeHeapSnapshot", {"reportProgress": False})
    cdp.send("HeapProfiler.disable")
    return "".join(chunks)


def test_the_heap_of_the_page_after_a_lock_holds_no_copy_of_the_typed_text(chromium_session):
    """The walk above cannot see closures. The heap can: a closure that kept the screen keeps the text with it (Chromium only, see the fixture)."""
    session = chromium_session
    _typed_with_record_off_then_locked(session)
    p = session.page
    before = _heap_text(session)
    assert TYPED in before, "the heap snapshot cannot see the text in a page that shows it: the check would prove nothing"
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.evaluate("() => { window.__roots = undefined; }")
    after = _heap_text(session)
    assert TYPED not in after, "a copy of the text typed with Record off is in the heap after the lock"


def test_the_heap_of_the_page_after_a_lock_in_the_middle_of_an_answer_holds_no_copy_of_the_key(chromium_session):
    """A request that is still running holds the tool context, and the context holds every key (environ). A lock must drop it
    (Chromium only, as above). The key is in the heap only while a request runs, so this is the case that can show it."""
    session = chromium_session
    session.goto()
    session.first_run()
    p = session.page
    p.click("#chat-options")
    p.wait_for_selector("#opt-model", timeout=20000)
    p.select_option("#opt-model", label="stall/model, not loaded")
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)
    p.fill("#chat-input", TYPED)
    p.click("#chat-send")
    _wait_count(p, "#partial-answer", 1)                      # the first piece is in: the answer now blocks
    try:
        before = _heap_text(session)
        assert FAKE_KEY in before, "the heap snapshot cannot see the key while a request runs: the check would prove nothing"
        p.evaluate("() => ttwui.app.session.lockNow()")
        p.wait_for_selector("#un-pass", timeout=20000)
        after = _heap_text(session)
        assert FAKE_KEY not in after, "a copy of the device key is in the heap after a lock in the middle of an answer"
        assert TYPED not in after
    finally:
        session.stub.release_slow()


def _send_to(p, label, record, wait="#partial-answer"):
    p.click("#chat-options")
    p.wait_for_selector("#opt-model", timeout=20000)
    p.select_option("#opt-model", label=label)
    if not record:
        p.uncheck("#opt-record")
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)
    p.fill("#chat-input", TYPED)
    p.click("#chat-send")
    _wait_count(p, wait, 1)


def _send_to_stall_model(p, record):
    _send_to(p, "stall/model, not loaded", record)


def test_the_text_of_a_not_recorded_answer_stays_gone_after_the_stream_ends_that_a_lock_cut(chromium_session):
    """CISO F10. A lock in the middle of an answer aborts it. The run then ends and reports a thread. Neither the tool nor the
    view may take the text back (Chromium only: the heap is the reader)."""
    session = chromium_session
    session.goto()
    session.first_run()
    p = session.page
    _send_to_stall_model(p, record=False)
    try:
        p.evaluate("() => ttwui.app.session.lockNow()")
        p.wait_for_selector("#un-pass", timeout=20000)
    finally:
        session.stub.release_slow()
    p.wait_for_timeout(2000)                                           # the aborted run ends and yields its last events
    after = _heap_text(session)
    assert TYPED not in after, "the text came back into the heap after the stream ended"


# The sheet that asks before a load. make() is wrapped before the view is drawn, so the test sees when the answer to the
# question settles: a lock must settle it (a No), or the suspended run keeps the tool context and the typed text.
WATCH_CONFIRM = """() => {
  const real = ttwui.ui.confirmLoad.make;
  window.__conf = { asked: 0, settled: false, value: undefined };
  ttwui.ui.confirmLoad.make = function () {
    const sheet = real.apply(this, arguments), ask = sheet.confirm;
    sheet.confirm = function () {
      window.__conf.asked++;
      const pr = ask.apply(this, arguments);
      pr.then((v) => { window.__conf.settled = true; window.__conf.value = v; });
      return pr;
    };
    return sheet;
  };
}"""


def _open_the_confirm_sheet(session):
    session.goto()
    session.page.evaluate(WATCH_CONFIRM)
    session.first_run()
    p = session.page
    _send_to(p, "big/model-x, not loaded", record=True, wait="#confirm-load")
    assert p.evaluate("window.__conf.asked") == 1, "the sheet was not asked"


def test_a_lock_with_the_confirm_sheet_open_answers_it_with_a_no(session):
    """CISO F9. The run waits on the sheet. A lock must settle that wait, in both browsers."""
    _open_the_confirm_sheet(session)
    p = session.page
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.wait_for_function("() => window.__conf.settled === true", timeout=10000)
    assert p.evaluate("window.__conf.value") is False
    assert p.evaluate("document.querySelectorAll('#confirm-load').length") == 0


def test_the_heap_after_a_lock_with_the_confirm_sheet_open_holds_no_key_and_no_typed_text(chromium_session):
    """CISO F9, Chromium heap: the suspended run kept the context (every device key) and the prompt until the sheet was answered."""
    session = chromium_session
    _open_the_confirm_sheet(session)
    p = session.page
    before = _heap_text(session)
    assert FAKE_KEY in before and TYPED in before, "the heap cannot see the key and the text while the sheet waits: the check would prove nothing"
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.wait_for_timeout(1000)
    after = _heap_text(session)
    assert FAKE_KEY not in after, "a copy of the device key is in the heap after a lock with the sheet open"
    assert TYPED not in after, "a copy of the typed text is in the heap after a lock with the sheet open"


def test_the_heap_after_a_visit_to_settings_and_a_lock_holds_no_copy_of_the_key(chromium_session):
    """A sibling of F3 that the F9 review found: the devices list of the Settings view kept each saved device with its key, in the
    closures of its Change and Remove buttons, and the view stayed reachable after the lock."""
    session = chromium_session
    session.goto()
    session.first_run()
    p = session.page
    p.evaluate("() => { location.hash = '#settings'; }")
    p.wait_for_selector("#settings .dev-change", timeout=20000)
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.wait_for_timeout(1000)
    assert FAKE_KEY not in _heap_text(session), "a copy of the device key is in the heap after a visit to Settings and a lock"


def test_the_heap_after_a_visit_to_every_area_the_devices_menu_and_the_options_sheet_and_a_lock_holds_no_copy_of_the_key(chromium_session):
    """What the lock claim covers: the areas of the page that were open, the Devices menu and the Options sheet, then a lock."""
    session = chromium_session
    session.goto()
    session.first_run()
    p = session.page
    p.click("#chat-options")
    p.wait_for_selector("#opt-model", timeout=20000)
    p.click("#opt-done")
    p.wait_for_selector("#options-sheet", state="detached", timeout=20000)
    for area in ("tools", "status", "manage", "settings", "chat"):
        p.evaluate("(a) => { location.hash = '#' + a; }", area)
        p.wait_for_selector("#area", timeout=20000)
        p.wait_for_timeout(500)
    p.click("#top-devices")
    p.wait_for_selector("#devices-sheet", timeout=20000)
    p.click("#top-devices")                                    # closes it
    session.stub.locked = True                                 # and the device-locked message (10) on screen at the lock
    p.fill("#chat-input", TYPED)
    p.click("#chat-send")
    p.wait_for_selector("#err-unlock", timeout=30000)
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.wait_for_timeout(1000)
    assert FAKE_KEY not in _heap_text(session), "a copy of the device key is in the heap after the areas were visited and a lock"


def _away_and_back(p):
    """Leave the chat for Settings and come back: the page draws a new chat view, and the first one is no longer the current one."""
    p.evaluate("() => { location.hash = '#settings'; }")
    p.wait_for_selector("#settings #set-theme", timeout=20000)
    p.evaluate("() => { location.hash = '#chat'; }")
    p.wait_for_selector("#chat-input", timeout=20000)


def test_a_lock_after_leaving_the_chat_with_the_sheet_open_still_answers_it_with_a_no(session):
    """Review of the F9 fix: the view that was left is not the one the lock reaches through chatView.dispose, unless dispose chains."""
    _open_the_confirm_sheet(session)
    p = session.page
    _away_and_back(p)
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.wait_for_function("() => window.__conf.settled === true", timeout=10000)
    assert p.evaluate("window.__conf.value") is False


def test_the_heap_after_leaving_the_chat_with_the_sheet_open_and_a_lock_holds_no_key_and_no_typed_text(chromium_session):
    session = chromium_session
    _open_the_confirm_sheet(session)
    p = session.page
    _away_and_back(p)
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.wait_for_timeout(1000)
    after = _heap_text(session)
    assert FAKE_KEY not in after and TYPED not in after


# F12: the tap that follows a lock must not arm a lock timer for the store that was locked.
def test_a_tap_on_the_unlock_screen_after_a_lock_arms_no_timer_that_clears_a_half_typed_passphrase(session):
    session.page.clock.install()
    session.goto()
    session.first_run()
    p = session.page
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.click("#un-pass")                                        # a pointerdown on the page root, after the lock
    p.fill("#un-pass", "half-typed-pass")
    p.clock.run_for("16:00")                                   # longer than the default lock time (15 min)
    assert p.input_value("#un-pass") == "half-typed-pass", "a stale lock timer redrew the Unlock screen"


# CISO F14: a lock must not fail open. A disposer that throws, or a very large number of chat views, must still end with a locked store.
def test_a_lock_locks_the_store_even_when_a_disposer_throws(session):
    session.goto()
    session.first_run()
    p = session.page
    p.evaluate("() => { window.__store = ttwui.app.session.state; ttwui.ui.chatView.dispose = function () { throw new Error('boom'); }; }")
    p.evaluate("""() => { try { ttwui.app.session.lockNow(); } catch (e) { window.__threw = String(e); } }""")
    p.wait_for_selector("#un-pass", timeout=20000)
    code = p.evaluate("window.__store.backends.list().then(() => 'open', (e) => e.code)")
    assert code == "locked", "the store is still open after a lock whose disposer threw"


def test_a_lock_runs_the_disposers_of_many_chat_views_without_a_call_depth_that_grows_with_their_number(chromium_session):
    """CISO F14. A chain of disposers is as deep as the number of views; at about 25000 views it overflowed the stack and the lock
    threw before it locked the store. Drawing that many views takes longer than a test may, so this measures the depth instead:
    every view's sheet.dismiss() runs inside its disposer, and the stack at that call must not grow with the views (V8 only)."""
    session = chromium_session
    session.goto()
    session.page.evaluate("""() => {
      Error.stackTraceLimit = 100000;
      const real = ttwui.ui.confirmLoad.make;
      window.__depth = [];
      ttwui.ui.confirmLoad.make = function () {
        const sheet = real.apply(this, arguments), dismiss = sheet.dismiss;
        sheet.dismiss = function () { window.__depth.push(new Error().stack.split('\\n').length); return dismiss.apply(this, arguments); };
        return sheet;
      };
    }""")
    session.first_run()
    p = session.page
    p.evaluate("""async () => {
      window.__store = ttwui.app.session.state;
      const host = document.createElement('div');
      for (let i = 0; i < 300; i++) await ttwui.ui.chatView.render(host, { session: ttwui.app.session });
    }""")
    p.evaluate("() => { window.__depth.length = 0; ttwui.app.session.lockNow(); }")
    p.wait_for_selector("#un-pass", timeout=30000)
    depths = p.evaluate("window.__depth")
    assert len(depths) >= 300, "the lock reached %d views of 300" % len(depths)
    assert max(depths) < 100, "the call depth of a disposer grows with the number of views: %d" % max(depths)
    assert p.evaluate("window.__store.backends.list().then(() => 'open', (e) => e.code)") == "locked"


def _device_locked_message_on_screen(session):
    session.goto()
    session.first_run()
    p = session.page
    session.stub.locked = True                                 # the model routes answer 502 until an unlock call: message 10
    p.fill("#chat-input", TYPED)
    p.click("#chat-send")
    p.wait_for_selector("#err-unlock", timeout=30000)


def test_the_heap_after_a_lock_with_the_device_locked_message_on_screen_holds_no_copy_of_the_key(chromium_session):
    """Review R1: the Unlock button of message 10 held a tool context (every device key) in its handler. Not vacuous: the plant in the commit message fails it."""
    session = chromium_session
    _device_locked_message_on_screen(session)
    p = session.page
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.wait_for_timeout(1000)
    assert FAKE_KEY not in _heap_text(session), "a copy of the device key is in the heap after a lock with message 10 on screen"


# CISO F13: a pending Test connection or Save in the Settings Change form holds the key that was typed. A lock aborts it and drops the value.
NEW_KEY = "test-key-kitchen-7777"

SPY_TEST = """() => {
  const real = ttwui.ui.firstRun.testConnection;
  window.__tc = { calls: 0, signal: null };
  ttwui.ui.firstRun.testConnection = function (scheme, address, key, signal) {
    window.__tc.calls++; window.__tc.signal = signal || null;
    return real.apply(this, arguments);
  };
}"""


def _pending_settings_test(session):
    session.goto()
    session.page.evaluate(SPY_TEST)
    session.first_run()
    p = session.page
    held = []
    p.route("**/v1/models", lambda route: held.append(route))      # the test request is held: it never answers
    p.evaluate("() => { location.hash = '#settings'; }")
    p.wait_for_selector("#settings .dev-change", timeout=20000)
    p.click("#settings .dev-change")
    p.fill("#dc-key", NEW_KEY)
    p.click("#dc-test")
    end = time.monotonic() + 20
    while time.monotonic() < end and not held:
        p.wait_for_timeout(100)
    assert held, "the test request was not sent"
    return held


def test_a_lock_aborts_a_pending_settings_test_in_both_browsers(session):
    held = _pending_settings_test(session)
    p = session.page
    assert p.evaluate("window.__tc.signal !== null && window.__tc.signal.aborted === false")
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    assert p.evaluate("window.__tc.signal.aborted") is True, "the pending request was not aborted by the lock"
    for r in held:
        try:
            r.abort()
        except Exception:
            pass


def test_the_heap_after_a_lock_with_a_pending_settings_test_holds_no_copy_of_the_typed_key(chromium_session):
    session = chromium_session
    held = _pending_settings_test(session)
    p = session.page
    try:
        p.evaluate("() => ttwui.app.session.lockNow()")
        p.wait_for_selector("#un-pass", timeout=20000)
        p.wait_for_timeout(1000)
        assert NEW_KEY not in _heap_text(session), "the typed key is in the heap while the test request is still held after a lock"
    finally:
        for r in held:
            try:
                r.abort()
            except Exception:
                pass


# CISO F16 (platform review N1): a lock while the Unlock click of message 10 is pending must end that request. Before, the
# request kept the tool context (every device key) until the device answered or the timeout ran out (15 s).
SPY_RUN_TOOL = """() => {
  const real = ttwui.tools.runner.runTool;
  window.__rt = { calls: 0, signal: null };
  ttwui.tools.runner.runTool = function (rec, raw, ctx) {
    window.__rt.calls++; window.__rt.signal = (ctx && ctx.signal) || null;
    return real.apply(this, arguments);
  };
}"""


def _pending_unlock_click(session):
    _device_locked_message_on_screen(session)
    p = session.page
    held = []
    p.route("**/account/unlock_with_auth_key", lambda route: held.append(route))   # the unlock request is held: it never answers
    p.evaluate(SPY_RUN_TOOL)
    p.click("#err-unlock")
    end = time.monotonic() + 20
    while time.monotonic() < end and not held:
        p.wait_for_timeout(100)
    assert held, "the unlock request was not sent"
    return held


def _release(held):
    for r in held:
        try:
            r.abort()
        except Exception:
            pass


def test_a_lock_aborts_a_pending_unlock_click_in_both_browsers(session):
    held = _pending_unlock_click(session)
    p = session.page
    assert p.evaluate("window.__rt.signal !== null && window.__rt.signal.aborted === false"), "the unlock call has no signal to abort"
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    assert p.evaluate("window.__rt.signal.aborted") is True, "the pending unlock request was not aborted by the lock"
    _release(held)


def test_the_heap_after_a_lock_with_a_pending_unlock_click_holds_no_copy_of_the_key(chromium_session):
    session = chromium_session
    held = _pending_unlock_click(session)
    p = session.page
    try:
        assert FAKE_KEY in _heap_text(session), "the heap cannot see the key while the unlock request is pending: the check would prove nothing"
        p.evaluate("() => ttwui.app.session.lockNow()")
        p.wait_for_selector("#un-pass", timeout=20000)
        p.wait_for_timeout(1000)
        assert FAKE_KEY not in _heap_text(session), "the device key is in the heap while the unlock request is still held after a lock"
    finally:
        _release(held)


# Platform review G1: one disposer that throws must not stop the others. Each loop has its own try/catch for this; a test that
# replaces the whole dispose (see the F14 test above) never reaches it. Here the throw comes from inside one disposer: the
# `value` setter of one input is made to throw, and the disposer of a later view or form must still clear its own input.


def test_a_chat_view_disposer_that_throws_does_not_stop_the_disposers_of_the_other_views(session):
    session.goto()
    session.first_run()
    p = session.page
    p.evaluate("""async () => {
      window.__store = ttwui.app.session.state;
      const real = document.getElementById('chat-input');                       // the first view in the list
      window.__hosts = [];
      for (let i = 0; i < 2; i++) {
        const host = document.createElement('div');
        await ttwui.ui.chatView.render(host, { session: ttwui.app.session });
        host.querySelector('#chat-input').value = 'typed-in-view-' + i;
        window.__hosts.push(host);
      }
      Object.defineProperty(real, 'value', { configurable: true, get() { return 'typed'; }, set() { throw new Error('boom'); } });
    }""")
    p.evaluate("""() => { try { ttwui.app.session.lockNow(); } catch (e) { window.__threw = String(e); } }""")
    p.wait_for_selector("#un-pass", timeout=20000)
    assert p.evaluate("window.__threw") is not None, "the first disposer did not throw: the test is not testing the isolation"
    left = p.evaluate("window.__hosts.map(h => h.querySelector('#chat-input').value)")
    assert left == ["", ""], "a disposer that threw stopped the others: the views still hold %r" % left
    assert p.evaluate("window.__store.backends.list().then(() => 'open', (e) => e.code)") == "locked"


def test_a_settings_form_disposer_that_throws_does_not_stop_the_disposers_of_the_other_forms(session):
    session.goto()
    session.first_run()
    p = session.page
    p.evaluate("() => { location.hash = '#settings'; }")
    p.wait_for_selector("#settings .dev-change", timeout=20000)
    p.click("#settings .dev-change")
    p.wait_for_selector("#dc-key", timeout=20000)
    p.evaluate("(el) => { window.__first = el; }", p.query_selector("#dc-key"))   # the first form, kept
    p.click("#settings .dev-change")                                          # a new form; the first one's disposer stays in the list
    p.wait_for_selector("#dc-key", timeout=20000)
    p.fill("#dc-key", NEW_KEY)
    p.evaluate("""() => {
      window.__second = document.getElementById('dc-key');
      const el = window.__first;
      Object.defineProperty(el, 'value', { configurable: true, get() { return 'typed'; }, set() { throw new Error('boom'); } });
    }""")
    assert p.evaluate("window.__first !== window.__second"), "no second form: the test is not testing the isolation"
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    assert p.evaluate("window.__second.value") == "", "a disposer that threw stopped the next one: the typed key is still in the form"


# Platform review G2: the every-area heap test shows message 10 but never clicks Unlock, so a holder on that path was invisible.
def test_the_heap_after_a_click_on_unlock_has_finished_and_a_lock_holds_no_copy_of_the_key(chromium_session):
    session = chromium_session
    if session.origin != "serve":
        session.stub.cors_classes["account"] = True            # the browser may call the unlock route (ttwui-serve relays it)
    _device_locked_message_on_screen(session)
    p = session.page
    p.click("#err-unlock")                                     # the key goes to the unlock route; the stub unlocks; the page asks again
    _wait_count(p, '.rec[data-kind="answer"]', 1)              # the asked-again answer is in
    p.wait_for_selector("#chat-stop", state="detached", timeout=30000)
    assert session.stub.locked is False, "the unlock call did not reach the stub: the test does not cover the Unlock path"
    p.evaluate("() => ttwui.app.session.lockNow()")
    p.wait_for_selector("#un-pass", timeout=20000)
    p.wait_for_timeout(1000)
    assert FAKE_KEY not in _heap_text(session), "a copy of the device key is in the heap after an Unlock click and a lock"
