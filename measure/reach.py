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
          "module_script_loads", "module_script_error", "classic_script_loads", "chat_note",
          "chat_status", "chat_error", "sse_first_event")
FIRST_EVENT_MS = 120000   # give up waiting for the first SSE event
CALL_MS = 300000          # give up on the whole chat call

_HOST = re.compile(r"^(?:[A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])(?::([0-9]+))?$")

PROBE_JS = "window.__module_ok = true;\n"
# a classic script, set up the way the page files will be (design 5 note): one global namespace
PROBE_CLASSIC_JS = ("(function () {\n  var ns = (globalThis.ttwui = globalThis.ttwui || {});\n"
                    "  ns.probe = { ok: true };\n  window.__classic_ok = true;\n})();\n")

PAGE_JS = """
async ([device, key, limits]) => {
  const base = 'http://' + device;
  const out = {
    secure_context: window.isSecureContext,
    crypto_subtle: !!(window.crypto && window.crypto.subtle),
    module_script_loads: window.__module_ok === true,
    classic_script_loads: window.__classic_ok === true && !!(window.ttwui && window.ttwui.probe && window.ttwui.probe.ok),
    chat_note: null,
    chat_status: null,
    chat_error: null,
    sse_first_event: false,
  };
  const auth = { Authorization: 'Bearer ' + key };
  const ctl = new AbortController();
  const stop = (note) => { if (!out.chat_note) out.chat_note = note; ctl.abort(); };
  const allTimer = setTimeout(() => stop('call timeout'), limits.call);
  let firstTimer = null;
  try {
    // The model is one that is already running and that /v1/models lists. A chat POST for any other model could start a load.
    const rr = await fetch(base + '/api/v1/models/running', { headers: auth, signal: ctl.signal });
    const running = rr.ok ? ((await rr.json()).running || []) : [];
    if (!running.length) {
      out.chat_note = rr.ok ? 'no model running; no chat POST sent' : 'running list unavailable; no chat POST sent';
      return out;
    }
    const lr = await fetch(base + '/v1/models', { headers: auth, signal: ctl.signal });
    const listed = lr.ok ? ((await lr.json()).data || []) : null;
    if (!listed) {
      out.chat_note = 'model list unavailable; no chat POST sent';
      return out;
    }
    // TTt's rule (tiinylib.py chat_models): with the flag on any entry only supports_chat counts;
    // with no flag anywhere (older firmware) service models are dropped by name and type.
    const hasFlag = listed.some((m) => 'supports_chat' in m);
    const service = /embed|rerank|asr|whisper|parakeet|tts|supertonic|kokoro|voxcpm|vibevoice|omnivoice|songgeneration|ace-step|foundation-1|z-image|qwen-image|flux|hidream|ernie-image|hunyuan3d|trellis|vllm-sr\\/d3/i;
    const skipType = /^(text embedding|text-to-speech|asr|text reranking|music generation)/i;
    const chatty = (m) => (hasFlag ? !!m.supports_chat : !service.test(m.id) && !skipType.test(m.type || ''));
    const usable = listed.filter((m) => running.includes(m.id) && chatty(m));
    const pick = usable[0];
    if (!pick) {
      out.chat_note = 'no running model is listed by /v1/models; no chat POST sent';
      return out;
    }
    firstTimer = setTimeout(() => { if (!out.sse_first_event) stop('first event timeout'); }, limits.first);
    const r = await fetch(base + '/v1/chat/completions', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: pick.id, messages: [{ role: 'user', content: 'Say hi.' }],
                             max_tokens: 8, stream: true }),
      signal: ctl.signal,
    });
    out.chat_status = r.status;
    if (!r.ok) {
      // the first 400 characters of the body, with the key and the address taken out before the cut
      const host = new URL(base).hostname;
      const secrets = [key, key.trim(), device, host, host.replace(/^\\[|\\]$/g, '')]
        .filter((x) => x).sort((a, b) => b.length - a.length);
      // Remove the secrets as written, then the plain text of the escapes (JSON, %XX, control characters),
      // then remove them again: a key that looks encoded still matches, and an encoded or split one does too.
      const redact = (t, list) => {
        for (const x of list) t = t.replace(new RegExp(x.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'), 'gi'), '<redacted>');
        return t;
      };
      let text = redact(await r.text(), [key, key.trim()].filter((x) => x).sort((a, b) => b.length - a.length));
      for (let i = 0; i < 3; i++) {
        const before = text;
        text = text.replace(/\\\\+u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\\\\+([\\/nrtbf])/g, (m, c) => (c === '/' ? '/' : ''))
          .replace(/%([0-9a-fA-F]{2})/g, (m, h) => (parseInt(h, 16) < 128 ? String.fromCharCode(parseInt(h, 16)) : m));
        if (text === before) break;
      }
      text = redact(text.replace(/[\x00-\x1f]+/g, ''), secrets);
      out.chat_error = text.slice(0, 400);
      return out;
    }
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
    if (!out.chat_note) out.chat_note = 'chat call failed: ' + String(e && e.name || 'error');
  } finally {
    clearTimeout(allTimer);
    if (firstTimer) clearTimeout(firstTimer);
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
            ipaddress.IPv6Address(value[1:value.index("]")])
        except ValueError:
            raise ValueError("TTWUI_REACH_DEVICE must be host or host:port") from None
    return value


def write_files(workdir: str) -> None:
    pathlib.Path(workdir, "index.html").write_text(build_page())
    pathlib.Path(workdir, "probe.js").write_text(PROBE_JS)
    pathlib.Path(workdir, "probe-classic.js").write_text(PROBE_CLASSIC_JS)


def check_files(workdir: str) -> None:
    """The probe files exist and the page names both, so a wrong path cannot pass for a browser block."""
    for name in ("probe.js", "probe-classic.js", "index.html"):
        if not pathlib.Path(workdir, name).is_file():
            raise RuntimeError("harness error: %s is missing, so a script result would mean nothing" % name)
    page = pathlib.Path(workdir, "index.html").read_text()
    for name in ("probe.js", "probe-classic.js"):
        if 'src="%s"' % name not in page:
            raise RuntimeError("harness error: index.html does not name %s" % name)


def build_page() -> str:
    return ('<!doctype html><meta charset="utf-8"><title>reach</title>\n'
            '<script type="module" src="probe.js"></script>\n'
            '<script src="probe-classic.js"></script>\n')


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


def _secrets(device: str, key: str, *more) -> list:
    """Every form of the device and key that could appear in text: as given, trimmed, host only."""
    host = device[1:device.index("]")] if device.startswith("[") else device.split(":")[0]
    return [s for s in (*more, key, key.strip(), device, host) if s]


def _decode(text: str) -> str:
    """The plain text of JSON escapes (\\uXXXX, \\/, \\n) and %XX forms, with control characters
    dropped, so an encoded or split secret can be matched. Same steps as the page."""
    for _ in range(3):
        before = text
        text = re.sub(r"\\+u([0-9a-fA-F]{4})", lambda m: chr(int(m[1], 16)), text)
        text = re.sub(r"\\+([/nrtbf])", lambda m: "/" if m[1] == "/" else "", text)
        text = re.sub(r"%([0-9a-fA-F]{2})", lambda m: chr(int(m[1], 16)) if int(m[1], 16) < 128 else m[0], text)
        if text == before:
            break
    return re.sub(r"[\x00-\x1f]+", "", text)


def _scrub(text: str, device: str, key: str, *more) -> str:
    """Remove the key as written, decode, then remove every form of the secrets.

    The first pass takes the key only: the host removed from inside an encoded key would leave the key in pieces.
    """
    return _clean(_decode(_clean(text, key, key.strip())), *_secrets(device, key, *more))


def _clean(text: str, *secrets) -> str:
    """Replace each secret, longest first and in any case, so a longer form is not left half-cut."""
    for secret in sorted({s for s in secrets if s}, key=len, reverse=True):
        text = re.sub(re.escape(secret), "<redacted>", text, flags=re.I)
    return text


def _measure(playwright, device: str, key: str, workdir: str, limits=(FIRST_EVENT_MS, CALL_MS)):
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
                    res = page.evaluate(PAGE_JS, [device, key, {"first": limits[0], "call": limits[1]}])
                    if res["module_script_loads"]:
                        res["module_script_error"] = None
                    else:
                        why = seen[0] if seen else "no console error; the flag was not set within 2 s"
                        res["module_script_error"] = _clean(why, *_secrets(device, key, workdir))[:300]
                    if res.get("chat_error"):
                        res["chat_error"] = _scrub(res["chat_error"], device, key, workdir)[:400]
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
        print("reach failed: %s: %s" % (type(e).__name__, _clean(str(e), *_secrets(device, key, workdir))[:300]),
              file=sys.stderr)
        return 1
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ))
