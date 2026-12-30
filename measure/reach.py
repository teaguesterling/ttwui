"""Browser reach measurement (plan Task 1).

Measures what a browser page can do against one device: secure context,
crypto.subtle, module scripts from a file:// page, and a streamed chat call.
The device address and key come from the environment and reach the page only
as arguments of page.evaluate(). Nothing is printed or written with them.
"""
import functools
import http.server
import json
import os
import pathlib
import shutil
import sys
import tempfile
import threading

VARS = ("TTWUI_REACH_DEVICE", "TTWUI_REACH_KEY")
FIELDS = ("browser", "page", "secure_context", "crypto_subtle",
          "module_script_loads", "chat_status", "sse_first_event")

PROBE_JS = "window.__module_ok = true;\n"

PAGE_JS = """
async ([device, key]) => {
  const base = 'http://' + device;
  const out = {
    secure_context: window.isSecureContext,
    crypto_subtle: !!(window.crypto && window.crypto.subtle),
    module_script_loads: window.__module_ok === true,
    chat_status: null,
    sse_first_event: false,
  };
  const auth = { Authorization: 'Bearer ' + key };
  try {
    const m = await fetch(base + '/v1/models', { headers: auth });
    const model = (await m.json()).data[0].id;
    const r = await fetch(base + '/v1/chat/completions', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say hi.' }],
                             max_tokens: 8, stream: true }),
    });
    out.chat_status = r.status;
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (!out.sse_first_event) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      if (buf.split('\\n').some((l) => l.startsWith('data:'))) out.sse_first_event = true;
    }
    await reader.cancel();
  } catch (e) {
    out.error = String(e && e.name || 'error');
  }
  return out;
}
"""


def build_page() -> str:
    return ('<!doctype html><meta charset="utf-8"><title>reach</title>\n'
            '<script type="module" src="probe.js"></script>\n')


def summarize(result: dict) -> dict:
    return {k: result.get(k) for k in FIELDS}


def _serve(directory: str):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    handler = functools.partial(Quiet, directory=directory)
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def _measure(playwright, device: str, key: str, workdir: str):
    pathlib.Path(workdir, "index.html").write_text(build_page())
    pathlib.Path(workdir, "probe.js").write_text(PROBE_JS)
    httpd = _serve(workdir)
    pages = {
        "file": "file://" + os.path.join(workdir, "index.html"),
        "http-localhost": "http://localhost:%d/index.html" % httpd.server_address[1],
    }
    results = []
    try:
        for name in ("chromium", "firefox"):
            browser = getattr(playwright, name).launch()
            try:
                for page_name, url in pages.items():
                    ctx = browser.new_context()
                    page = ctx.new_page()
                    page.goto(url)
                    try:
                        page.wait_for_function("window.__module_ok === true", timeout=2000)
                    except Exception:
                        pass  # not loaded: the page script reports it as false
                    res = page.evaluate(PAGE_JS, [device, key])
                    res.update(browser=name, page=page_name)
                    results.append(summarize(res))
                    ctx.close()
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    return results


def main(argv, environ) -> int:
    if not all(environ.get(v) for v in VARS):
        print("set both %s and %s" % VARS, file=sys.stderr)
        return 2
    from playwright.sync_api import sync_playwright
    workdir = tempfile.mkdtemp()
    try:
        with sync_playwright() as p:
            for row in _measure(p, environ[VARS[0]], environ[VARS[1]], workdir):
                print(json.dumps(row), flush=True)
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ))
