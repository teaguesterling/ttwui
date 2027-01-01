"""Route classes measured against the stub (plan Task 9b, unlock route and phone).

For each browser, page origin and method, calls the four routes that version one
adds (unlock, connect, interrupt, start/stream) and prints one JSON line each:
{"browser","page","method","route","cors_account","status"}. `status` is the HTTP
status, "blocked" for a browser CORS, mixed-content or network failure, or "timeout".

Against the stub only. The stub is on loopback, which browsers treat as potentially
trustworthy, so a mixed-content block is not measured here. The fake key never
reaches the output. A real device needs its own run by the person the lead names.
"""
import importlib.machinery
import importlib.util
import json
import pathlib
import ssl
import sys
import tempfile
import threading
from urllib.parse import quote

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tests.helpers.tls import make_test_cert  # noqa: E402
from tests.stub_device import KEY, MODELS, StubDevice  # noqa: E402

BROWSERS = ("chromium", "firefox")
PAGES = ("file", "http-localhost", "https-localhost")
METHODS = ("direct", "serve")
PROFILES = {  # name of cors_account -> cors_classes
    False: {"model": True, "system": False, "account": False},
    True: {"model": True, "system": True, "account": True},
}
CALL_MS = 10000
MODEL_ID = quote(MODELS[0], safe="")

# route -> (HTTP method, path, needs the key header, JSON body)
ROUTES = {
    "unlock": ("POST", "/api/v1/account/unlock_with_auth_key", False, {"auth_key": KEY}),
    # TTt data_state() sends POST /connect with an empty auth_key (tiinylib.py @ 8bb899e)
    "connect": ("POST", "/api/v1/connect", False, {"auth_key": ""}),
    "interrupt": ("POST", "/api/v1/models/%s/interrupt" % MODEL_ID, True, {}),
    "start_stream": ("POST", "/api/v1/models/%s/start/stream" % MODEL_ID, True, {}),
}

PAGE_JS = """
async ([calls, limit]) => {
  const out = {};
  for (const c of calls) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), limit);
    try {
      const r = await fetch(c.url, { method: c.method, headers: c.headers, body: c.body,
                                     cache: 'no-store', signal: ctl.signal });
      out[c.route] = r.status;
      try { await r.body.cancel(); } catch (e) { /* the body is not needed */ }
    } catch (e) {
      out[c.route] = ctl.signal.aborted ? 'timeout' : 'blocked';
    } finally {
      clearTimeout(timer);
    }
  }
  return out;
}
"""


def _load_serve():
    path = str(ROOT / "bin" / "ttwui-serve")
    loader = importlib.machinery.SourceFileLoader("ttwui_serve_routes", path)
    spec = importlib.util.spec_from_loader("ttwui_serve_routes", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def build_calls(method, stub_addr, serve_origin):
    """The fetch descriptions for one method: `direct` goes to the stub, `serve` through ttwui-serve."""
    calls = []
    for name, (verb, path, keyed, body) in ROUTES.items():
        headers = {}
        if keyed:
            # direct: the device reads Authorization; through serve the key travels in the device-key header
            headers["Authorization" if method == "direct" else "X-Ttwui-Device-Auth"] = "Bearer " + KEY
        if body is not None:
            headers["Content-Type"] = "application/json"
        if method == "direct":
            url = "http://%s%s" % (stub_addr, path)
        else:
            url = "%s/proxy/kitchen%s" % (serve_origin, path)
            headers["X-Ttwui-Target"] = "http://" + stub_addr
        calls.append({"route": name, "method": verb, "url": url, "headers": headers,
                      "body": None if body is None else json.dumps(body)})
    return calls


def _start(module, web, **options):
    # the page folder is a scratch one, so name the real records: the allowlist is built from them
    server = module.make_server(web, "127.0.0.1", 0, log_stream=open("/dev/null", "w"),
                                records_dir=str(ROOT / "web" / "tools" / "records"), **options)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def measure(playwright, browsers=BROWSERS):
    """Yield one row per case."""
    module = _load_serve()
    with tempfile.TemporaryDirectory() as tmp:
        web = pathlib.Path(tmp, "web")
        web.mkdir()
        (web / "index.html").write_text("<!doctype html><meta charset=utf-8><title>routes</title>\n")
        certs = pathlib.Path(tmp, "certs")
        certs.mkdir()
        cert, key = make_test_cert(certs)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(str(cert), str(key))
        http_serve = _start(module, str(web))
        https_serve = _start(module, str(web), ssl_context=ctx)
        origins = {
            "file": ("file://%s" % (web / "index.html"), "http://localhost:%d" % http_serve.server_address[1]),
            "http-localhost": ("http://localhost:%d/index.html" % http_serve.server_address[1],
                               "http://localhost:%d" % http_serve.server_address[1]),
            "https-localhost": ("https://localhost:%d/index.html" % https_serve.server_address[1],
                                "https://localhost:%d" % https_serve.server_address[1]),
        }
        try:
            for cors_account, classes in PROFILES.items():
                stub = StubDevice(cors_classes=classes)
                stub_addr = stub.start()
                try:
                    for name in browsers:
                        browser = getattr(playwright, name).launch()
                        try:
                            for page_name in PAGES:
                                url, serve_origin = origins[page_name]
                                for method in METHODS:
                                    context = browser.new_context(ignore_https_errors=True)
                                    page = context.new_page()
                                    page.goto(url)
                                    calls = build_calls(method, stub_addr, serve_origin)
                                    got = page.evaluate(PAGE_JS, [calls, CALL_MS])
                                    context.close()
                                    for route in ROUTES:
                                        yield {"browser": name, "page": page_name, "method": method,
                                               "route": route, "cors_account": cors_account,
                                               "status": got[route]}
                        finally:
                            browser.close()
                finally:
                    stub.stop()
        finally:
            for s in (http_serve, https_serve):
                s.shutdown()
                s.server_close()


def main(argv, environ=None) -> int:
    """Runs against the stub and takes no variable. TTWUI_REACH_DEVICE and TTWUI_REACH_KEY
    belong to measure/reach.py and a real device; this script ignores them."""
    browsers = BROWSERS
    if argv[:1] == ["--browsers"] and len(argv) > 1:
        browsers = tuple(argv[1].split(","))
    elif argv:
        print("usage: routes.py [--browsers chromium,firefox]", file=sys.stderr)
        return 2
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        for row in measure(p, browsers):
            print(json.dumps(row), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], None))
