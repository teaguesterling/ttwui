"""Task 23: the Options sheet. Each control is driven in the page; the stub says what the next request held."""
import json
import time

from tests.page.conftest import FAKE_KEY, PASSPHRASE, add_saved_devices

TURBO = "Qwen/Qwen3.6-35B-A3B-Turbo"
GEMMA = "google/gemma-4-26B-A4B-it"


def _start(session):
    session.goto()
    session.first_run()
    return session.page.evaluate("ttwui.app.session.state.backends.list().then(l => l[0].id)")


def _open(session, thread_id=None):
    session.page.evaluate("""async (threadId) => {
      const s = ttwui.app.session;
      const thread = threadId ? await s.state.threads.get(threadId).then((t) => t && Object.assign({id: threadId}, t)) : null;
      const old = document.getElementById('opt-host'); if (old) old.remove();
      const host = document.createElement('div'); host.id = 'opt-host'; document.getElementById('app').appendChild(host);
      window.__result = null;
      await ttwui.ui.options.render(host, {session: s, thread, onDone: (r) => { window.__result = r; }});
    }""", thread_id)
    session.page.wait_for_selector("#opt-model", timeout=20000)


def _limits(session):
    """Limits starts closed: open it before a field in it can be used."""
    if not session.page.evaluate("document.getElementById('opt-limits').open"):
        session.page.click("#opt-limits summary")


def _done(session):
    session.page.click("#opt-done")
    end = time.monotonic() + 15
    while time.monotonic() < end:
        r = session.page.evaluate("window.__result")
        if r:
            return r
        session.page.wait_for_timeout(50)
    raise AssertionError("the sheet gave no result")


def _chat(session, device, params, thread=None, prompt="hi"):
    """One chat.run with the params the sheet gave. Returns [(type, detail)] of every event."""
    return session.page.evaluate("""async ([id, params, thread, prompt]) => {
      const ctx = await ttwui.app.session.ctxFor(id);
      const out = [];
      try {
        for await (const ev of ttwui.tools.chat.run(Object.assign({prompt, thread}, params), ctx)) {
          if (ev.type === 'record') out.push(['record', ev.record.kind + ':' + (ev.record.code || '')]);
          else if (ev.type === 'done') out.push(['done', ev.cut]);
        }
      } catch (e) { out.push(['threw', e.code]); }
      return out;
    }""", [device, params, thread, prompt])


def _body(stub):
    return json.loads(stub.last_body)


def test_model_sends_the_model_id_and_a_role_is_turned_into_an_id(session):
    dev = _start(session)
    _open(session)
    session.page.select_option("#opt-model", label=TURBO + ", loaded")
    r = _done(session)
    assert r["params"]["model"] == TURBO and r["device"] == dev
    _chat(session, dev, r["params"])
    assert _body(session.stub)["model"] == TURBO
    _open(session)
    label = session.page.eval_on_selector("#opt-model", "s => Array.from(s.options).map(o => o.text).find(t => t.startsWith('smart: '))")
    session.page.select_option("#opt-model", label=label)
    r = _done(session)
    assert r["params"]["model"] == "smart"                      # the sheet sends the role; the tool turns it into an id
    _chat(session, dev, r["params"])
    assert _body(session.stub)["model"] == TURBO                # smart resolves to the model the stub has installed


def test_think_first_off_sends_enable_thinking_false_at_the_top_of_chat_template_kwargs(session):
    dev = _start(session)
    _open(session)
    session.page.select_option("#opt-model", label=TURBO + ", loaded")
    assert session.page.is_checked("#opt-think")                # the stub model thinks by default
    session.page.uncheck("#opt-think")
    r = _done(session)
    assert r["params"]["think"] is False
    _chat(session, dev, r["params"])
    assert _body(session.stub)["chat_template_kwargs"] == {"enable_thinking": False}
    # untouched: nothing is sent about thinking
    _open(session)
    session.page.select_option("#opt-model", label=TURBO + ", loaded")
    r = _done(session)
    assert r["params"]["think"] is None
    _chat(session, dev, r["params"])
    assert "chat_template_kwargs" not in _body(session.stub)


def test_think_first_is_disabled_for_a_model_that_cannot_change_it(session):
    _start(session)
    _open(session)
    session.page.select_option("#opt-model", label="think/fixed, not loaded")
    assert session.page.is_disabled("#opt-think")
    assert "does not let you change" in session.page.inner_text("#opt-think-note")
    session.page.select_option("#opt-model", label=TURBO + ", loaded")
    assert not session.page.is_disabled("#opt-think")
    session.page.select_option("#opt-model", label="think/fixed, not loaded")
    assert _done(session)["params"]["think"] is None


def test_longest_answer_sends_max_tokens(session):
    dev = _start(session)
    _open(session)
    session.page.select_option("#opt-model", label=TURBO + ", loaded")
    _limits(session)
    session.page.fill("#opt-max", "77")
    r = _done(session)
    assert r["params"]["max_tokens"] == 77
    _chat(session, dev, r["params"])
    assert _body(session.stub)["max_tokens"] == 77


def test_a_number_outside_the_limits_is_refused_and_nothing_is_returned(session):
    _start(session)
    _open(session)
    _limits(session)
    session.page.fill("#opt-max", "0")
    session.page.click("#opt-done")
    session.page.wait_for_selector("#opt-error:not([hidden])")
    assert session.page.evaluate("window.__result") is None


def test_timeout_ends_the_request_after_n_seconds(session):
    dev = _start(session)
    session.stub.running.append("slow/model")                   # loaded, so no load sheet; the model blocks until released
    _open(session)
    session.page.select_option("#opt-model", label="slow/model, loaded")
    _limits(session)
    session.page.fill("#opt-timeout", "1")
    r = _done(session)
    assert r["params"]["timeout"] == 1
    start = time.monotonic()
    events = _chat(session, dev, r["params"])
    took = time.monotonic() - start
    session.stub.release_slow()
    assert ["threw", "timeout"] in events or ["record", "error:timeout"] in events, events
    assert took < 10, took


def test_when_an_answer_is_cut_changes_how_cut_model_shows(session):
    dev = _start(session)
    session.stub.running.append("cut/model")
    seen = {}
    for level in ("ok", "warn", "error", "fail"):
        _open(session)
        session.page.select_option("#opt-model", label="cut/model, loaded")
        _limits(session)
        session.page.select_option("#opt-cut", level)
        r = _done(session)
        assert r["params"]["cutoff"] == level
        seen[level] = _chat(session, dev, r["params"], prompt="hi " + level)
    done = {k: [e[1] for e in v if e[0] == "done"] for k, v in seen.items()}
    assert done["ok"][0]["cut"] is True and done["ok"][0]["notice"] is None
    assert done["warn"][0]["notice"] and done["warn"][0]["exitCode"] == 0
    assert done["error"][0]["notice"] and done["error"][0]["exitCode"] == 4 and not done["error"][0]["withhold"]
    assert done["fail"][0]["withhold"] is True
    assert ["record", "error:cut"] in seen["fail"] and ["record", "answer:"] in seen["ok"]


def test_record_off_writes_nothing_to_the_store(session):
    dev = _start(session)
    p = session.page
    _open(session)
    p.select_option("#opt-model", label=TURBO + ", loaded")
    p.uncheck("#opt-record")
    r = _done(session)
    assert r["params"]["record"] is False
    _chat(session, dev, r["params"], thread="thread-off")
    assert p.evaluate("ttwui.app.session.state.threads.list().then(l => l.length)") == 0
    _open(session)                                              # positive control: record on writes the thread
    p.select_option("#opt-model", label=TURBO + ", loaded")
    r = _done(session)
    assert r["params"]["record"] is True
    _chat(session, dev, r["params"], thread="thread-on")
    assert p.evaluate("ttwui.app.session.state.threads.list().then(l => l.map(t => t.id))") == ["thread-on"]


def test_keep_these_for_the_rest_of_this_thread_stores_the_options_and_a_reload_shows_them(session):
    dev = _start(session)
    p = session.page
    p.evaluate("ttwui.app.session.state.threads.put('t1', {name: 'kept', device: 'best', options: null, records: []})")
    _open(session, "t1")
    assert p.is_checked("#opt-keep")
    _limits(session)
    p.fill("#opt-max", "321")
    p.select_option("#opt-cut", "warn")
    r = _done(session)
    assert r["keep"] is True
    stored = p.evaluate("ttwui.app.session.state.threads.get('t1').then(t => t.options)")
    assert stored["max_tokens"] == 321 and stored["cutoff"] == "warn"
    p.reload()
    p.wait_for_selector("#un-pass")
    p.fill("#un-pass", PASSPHRASE)
    p.click("#un-go")
    p.wait_for_selector("#thread", timeout=30000)
    _open(session, "t1")
    assert p.evaluate("document.getElementById('opt-max').value") == "321" and p.input_value("#opt-cut") == "warn"
    # not kept: the thread record does not change
    _limits(session)
    p.fill("#opt-max", "55")
    p.uncheck("#opt-keep")
    r = _done(session)
    assert r["keep"] is False and r["params"]["max_tokens"] == 55
    assert p.evaluate("ttwui.app.session.state.threads.get('t1').then(t => t.options.max_tokens)") == 321


def test_the_model_list_shows_loaded_and_not_loaded_in_two_groups(session):
    _start(session)
    _open(session)
    groups = session.page.evaluate("Array.from(document.querySelectorAll('#opt-model optgroup')).map(g => g.label)")
    assert groups[0] == "Roles for chat" and len(groups) == 2
    texts = session.page.evaluate("Array.from(document.querySelectorAll('#opt-model option')).map(o => o.text)")
    assert TURBO + ", loaded" in texts and GEMMA + ", not loaded" in texts
    assert any(t.startswith("smart: ") and t.endswith(", loaded") for t in texts)


def test_limits_starts_closed_and_model_and_switches_start_open(session):
    _start(session)
    _open(session)
    p = session.page
    assert p.evaluate("document.getElementById('opt-limits').open") is False
    assert p.evaluate("document.getElementById('opt-switches').open") is True
    assert p.evaluate("document.getElementById('opt-model').closest('details')") is None     # the Model list is not in a collapsed section


def test_a_model_id_from_a_device_is_text_and_never_markup(session):
    _start(session)
    evil = "<img src=x onerror=window.__pwned=1>"
    session.stub.model_entries = [{"id": evil}, {"id": TURBO}]
    _open(session)
    p = session.page
    host = "document.getElementById('opt-host')"
    assert p.evaluate("%s.querySelectorAll('img').length" % host) == 0, "a device's text became an element"
    texts = p.evaluate("Array.from(document.querySelectorAll('#opt-model option')).map(o => o.text)")
    assert any(evil in t for t in texts), texts
    assert p.evaluate("window.__pwned") is None
