"""Page tests: Playwright against the page on three origins (file, a plain static server, ttwui-serve), in two browsers.

The three are origins of the page, not modes. Every test makes a new browser context, so no profile is left behind.
"""
import functools
import http.server
import pathlib
import threading

import pytest

from tests.py.conftest import ROOT, start_serve, stub  # noqa: F401  (fixtures)

WEB = ROOT / "web"
FAKE_KEY = "test-key-kitchen-0000"
PASSPHRASE = "zxqjwvkp-test"
BROWSERS = ["chromium", "firefox"]
ORIGINS = ["file", "http", "serve"]
COMBOS = [(b, o) for b in BROWSERS for o in ORIGINS]


# Module scope, not session scope: the sync Playwright driver keeps an asyncio loop running in the test thread until it
# exits. A session-wide driver left that loop running, so a later test file that starts its own sync Playwright
# (tests/py/test_reach_*.py) failed with "Sync API inside the asyncio loop" in one combined run.
@pytest.fixture(scope="module")
def pw():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        yield p


@pytest.fixture(scope="module")
def browsers(pw):
    opened = {}

    def get(name):
        if name not in opened:
            opened[name] = getattr(pw, name).launch()
        return opened[name]

    yield get
    for b in opened.values():
        b.close()


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@pytest.fixture
def http_url():
    handler = functools.partial(_Quiet, directory=str(WEB))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield "http://127.0.0.1:%d/index.html" % srv.server_address[1]
    srv.shutdown()
    srv.server_close()


@pytest.fixture
def file_url():
    return (WEB / "index.html").as_uri()


@pytest.fixture
def serve_url(start_serve):
    s = start_serve()
    return "http://127.0.0.1:%d/" % s.port


@pytest.fixture(params=COMBOS, ids=["%s-%s" % c for c in COMBOS])
def combo(request, browsers, file_url, http_url, serve_url):
    """(browser name, origin name, url). One new context and page per test."""
    name, origin = request.param
    url = {"file": file_url, "http": http_url, "serve": serve_url}[origin]
    return name, origin, url


class Session:
    def __init__(self, browser, name, origin, url, stub, **context_options):
        self.ctx = browser.new_context(**context_options)
        self.page = self.ctx.new_page()
        self.name, self.origin, self.url, self.stub = name, origin, url, stub
        self.console = []
        self._stub_count = 0
        self.violations = []
        self.requests = []
        self.page.on("console", lambda m: self.console.append((m.type, m.text)))
        self.page.on("request", lambda r: self.requests.append(r.url))
        self.page.add_init_script(
            "window.__violations=[];document.addEventListener('securitypolicyviolation',e=>window.__violations.push("
            "{d:e.effectiveDirective,u:e.blockedURI}));")

    def goto(self, hash=""):
        self.page.goto(self.url + hash)
        self.page.wait_for_selector("#app > *", timeout=20000)

    @property
    def device_url(self):
        return "http://" + self.stub.addr

    def first_run(self, passphrase=PASSPHRASE, key=FAKE_KEY):
        p = self.page
        p.fill("#fr-address", self.device_url)
        p.fill("#fr-key", key)
        p.fill("#fr-pass", passphrase)
        p.click("#fr-save")
        p.wait_for_selector("#thread", timeout=30000)

    def goto_fresh(self, hash):
        """A new load of the page at a hash, as a link would give (a hash-only goto is not a new load)."""
        self.page.goto("about:blank")
        self.page.goto(self.url + hash)

    def wait_result(self, pred=lambda t: bool(t) and not t.startswith("Testing"), timeout=30.0):
        """Poll #fr-result (the page's CSP forbids eval, so wait_for_function cannot be used)."""
        import time
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            text = self.page.inner_text("#fr-result")
            if pred(text):
                return text
            self.page.wait_for_timeout(50)
        raise AssertionError("no matching #fr-result; last text: %r" % self.page.inner_text("#fr-result"))

    def violations_seen(self):
        return self.page.evaluate("window.__violations")

    def poll(self, expr, pred, timeout=15.0):
        """Poll a page expression (a function or an expression string) until pred(value) holds, with a deadline. Returns the last
        value, true or not: the caller's assertion then fails with its own message. Waits with wait_for_timeout, which lets page
        events and route callbacks run (time.sleep does not)."""
        import time
        end = time.monotonic() + timeout
        value = self.page.evaluate(expr)
        while not pred(value) and time.monotonic() < end:
            self.page.wait_for_timeout(50)
            value = self.page.evaluate(expr)
        return value

    def close(self):
        self.ctx.close()


@pytest.fixture
def session(combo, browsers, stub):
    name, origin, url = combo
    s = Session(browsers(name), name, origin, url, stub)
    yield s
    s.close()


@pytest.fixture
def more_stubs():
    """A factory: more_stubs(n) -> n more stub devices (each with .addr), stopped after the test."""
    from tests.stub_device import StubDevice
    made = []

    def make(n=1, **kw):
        out = []
        for _ in range(n):
            s = StubDevice(**kw)
            s.addr = s.start()
            made.append(s)
            out.append(s)
        return out

    yield make
    for s in made:
        s.stop()


def device_key(dev_id):
    """Each saved device has its own fake key, so a test can tell one device's key from another's."""
    return "test-key-%s-0000" % dev_id


def add_saved_devices(session, devices):
    """Save more devices (id -> stub) in the open store, then reload and unlock, so the tight policy lists their origins.
    The policy can only tighten, so a device saved after the unlock could not be called until the next load.
    Each gets its own key (`device_key(id)`), and its stub accepts that key."""
    for dev_id, stub in devices.items():
        stub.key = device_key(dev_id)
        session.page.evaluate(
            "async ([id, addr, key]) => { await ttwui.app.session.state.backends.put({id, name: id, kind: 'device', scheme: 'http', address: addr, key}); }",
            [dev_id, stub.addr, device_key(dev_id)])
    session.page.reload()
    session.page.wait_for_selector("#un-pass")
    session.page.fill("#un-pass", PASSPHRASE)
    session.page.click("#un-go")
    session.page.wait_for_selector("#thread", timeout=30000)


def chat_to(session, device_id, model="Qwen/Qwen3.6-35B-A3B-Turbo"):
    """One real chat.run to a saved device through the page's own transport. Returns the kinds of the records it made."""
    return session.page.evaluate(
        """async ([id, model]) => {
          const ctx = await ttwui.app.session.ctxFor(id);
          const kinds = [];
          try { for await (const ev of ttwui.tools.chat.run({prompt: 'hi', model, record: false}, ctx)) if (ev.type === 'record') kinds.push(ev.record.kind + ':' + (ev.record.code || '')); }
          catch (e) { kinds.push('threw:' + e.code); }
          return kinds;
        }""", [device_id, model])


def dump_storage(page):
    """Every value in localStorage, sessionStorage and the IndexedDB of the page, as one text."""
    return page.evaluate("""async () => {
      const out = [JSON.stringify({...localStorage}), JSON.stringify({...sessionStorage})];
      const dbs = (indexedDB.databases ? await indexedDB.databases() : [{name: 'ttwui'}]);
      for (const info of dbs) {
        const db = await new Promise((ok, no) => { const r = indexedDB.open(info.name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
        for (const name of db.objectStoreNames) {
          const rows = await new Promise((ok, no) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
          const keys = await new Promise((ok, no) => { const r = db.transaction(name).objectStore(name).getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
          out.push(JSON.stringify([keys, rows], (k, v) => (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? Array.from(new Uint8Array(v.buffer || v)) : v)));
        }
        db.close();
      }
      return out.join('\\n');
    }""")


def whole_page_text(page):
    """All text and every attribute value of the DOM, as one string."""
    return page.evaluate("""() => {
      const parts = [document.documentElement.outerHTML, location.href, document.title];
      return parts.join('\\n');
    }""")


# What the chat view does with one failed exchange, without the view: the same calls in the same order (Task 24). It runs one
# chat.run to a saved device with the real Confirm a load sheet, then shows the message for the last record into #area.
_FORCE_JS = """([id, model, params]) => {
  window.__force = { done: false, shown: null, kinds: [] };
  (async () => {
    const session = ttwui.app.session;
    const host = document.getElementById('area');
    const box = document.createElement('div'); box.id = 'force-box'; host.appendChild(box);
    const sheetHost = document.createElement('div'); sheetHost.id = 'force-sheet'; host.appendChild(sheetHost);
    const sheet = ttwui.ui.confirmLoad.make(sheetHost, {});
    let ctx = null, last = null, thrown = null;
    async function attempt() {
      ctx = Object.assign(await session.ctxFor(id), { confirm: sheet.confirm });
      last = null;
      try {
        for await (const ev of ttwui.tools.chat.run(Object.assign({ prompt: 'hi', model, record: false }, params), ctx)) {
          if (ev.type === 'record') { last = ev.record; window.__force.kinds.push(ev.record.kind + ':' + (ev.record.code || '')); }
          if (ev.type === 'piece') sheet.finish();
        }
      } catch (e) { thrown = e; }
      sheet.finish();
    }
    try { await attempt(); } catch (e) { thrown = e; window.__force.ctxError = e.code || String(e); }
    const E = ttwui.ui.errors;
    const code = last ? E.codeOfRecord(last) : (thrown && thrown.code);
    window.__force.code = code;
    if (code) {
      let note = null;
      const limit = last && last.options ? last.options.max_tokens : undefined;
      const on = E.handlers(session, ctx || {}, { retry: async () => { window.__force.retried = true; await attempt(); box.textContent = ''; const c2 = last ? E.codeOfRecord(last) : null; window.__force.answeredAfterRetry = !c2 && !!last; }, continue: () => {}, limit: () => {} }, () => note);
      note = await E.show(box, { code }, ctx || { backend: { id }, transport: session.transport }, { model, limit, next: E.continueTokens(limit), unloaded: sheet.unloaded(), on });
      window.__force.shown = note ? [note.getAttribute('data-error'), note.getAttribute('data-variant'), note.textContent] : null;
    }
    window.__force.done = true;
  })();
}"""


def start_force(session, device_id, model, **params):
    session.page.evaluate(_FORCE_JS, [device_id, model, params])


def wait_force(session, timeout=30.0):
    """Poll until the forced exchange has shown its message; returns (id, variant, text) or None."""
    import time
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        st = session.page.evaluate("window.__force")
        if st and st["done"]:
            return tuple(st["shown"]) if st["shown"] else None
        session.page.wait_for_timeout(100)
    raise AssertionError("the forced exchange did not finish: %r" % session.page.evaluate("window.__force"))


def force(session, device_id, model, **params):
    start_force(session, device_id, model, **params)
    return wait_force(session)
