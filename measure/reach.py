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
import re
import shutil
import sys
import tempfile
import threading

VARS = ("TTWUI_REACH_DEVICE", "TTWUI_REACH_KEY")
FIELDS = ("browser", "page", "secure_context", "crypto_subtle",
          "module_script_loads", "module_script_error", "chat_status", "sse_first_event")

_HOST = re.compile(r"^(?:[A-Za-z0-9._-]+|\[[0-9A-Fa-f:.%A-Za-z]+\])(?::([0-9]+))?$")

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


def check_device(value: str) -> str:
    """host or host:port only: no scheme, path, userinfo, query, fragment or space."""
    m = _HOST.fullmatch(value or "")
    if not m or (m.group(1) is not None and not 1 <= int(m.group(1)) <= 65535):
        raise ValueError("TTWUI_REACH_DEVICE must be host or host:port")
    if value.startswith("["):
        import ipaddress
        try:
            ipaddress.IPv6Address(value[1:value.index("]")].split("%")[0])
        except ValueError:
            raise ValueError("TTWUI_REACH_DEVICE must be host or host:port") from None
    return value


def write_files(workdir: str) -> None:
    pathlib.Path(workdir, "index.html").write_text(build_page())
    pathlib.Path(workdir, "probe.js").write_text(PROBE_JS)


def check_files(workdir: str) -> None:
    for name in ("probe.js", "index.html"):
        if not pathlib.Path(workdir, name).is_file():
            raise RuntimeError("harness error: %s is missing, so a module result would mean nothing" % name)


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


def _clean(text: str, *secrets) -> str:
    for secret in secrets:
        if secret:
            text = text.replace(secret, "<redacted>")
    return text


def _measure(playwright, device: str, key: str, workdir: str):
    write_files(workdir)
    check_files(workdir)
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
                    errors = []
                    page.on("console", lambda m, e=errors: e.append(m.text) if m.type == "error" else None)
                    page.goto(url)
                    try:
                        page.wait_for_function("window.__module_ok === true", timeout=2000)
                    except Exception:
                        pass  # not loaded: the page script reports it as false
                    seen = list(errors)  # before the device call, so no device text is in it
                    res = page.evaluate(PAGE_JS, [device, key])
                    if res["module_script_loads"]:
                        res["module_script_error"] = None
                    else:
                        why = seen[0] if seen else "no console error; the flag was not set within 2 s"
                        res["module_script_error"] = _clean(why, workdir, device, key)[:300]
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
    device, key = environ[VARS[0]], environ[VARS[1]]
    try:
        check_device(device)
    except ValueError as e:
        print(e, file=sys.stderr)
        return 2
    workdir = tempfile.mkdtemp()
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            for row in _measure(p, device, key, workdir):
                print(json.dumps(row), flush=True)
    except Exception as e:
        print("reach failed: %s: %s" % (type(e).__name__, _clean(str(e), workdir, device, key)[:300]),
              file=sys.stderr)
        return 1
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ))
