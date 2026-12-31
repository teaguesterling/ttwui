import json
import threading
import time

import pytest

from tests.py.conftest import OpenAllowlist
from tests.stub_device import KEY, TURBO

CHAT = "/proxy/kitchen/v1/chat/completions"
MARKER = "MARKER-BODY-7"


@pytest.fixture
def serve(start_serve):
    # these tests send stub aid paths and queries that no tool record lists (the allowlist has its own tests)
    return start_serve(allowlist=OpenAllowlist())


def _h(stub, **extra):
    h = {"X-Ttwui-Target": "http://" + stub.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY,
         "Content-Type": "application/json"}
    h.update(extra)
    return h


def _wait_lines(serve, n, limit=5):
    """The server writes its log line after the answer, so wait (poll, no fixed sleep) for n lines."""
    end = time.monotonic() + limit
    while serve.log.getvalue().count("\n") < n and time.monotonic() < end:
        time.sleep(0.01)
    assert serve.log.getvalue().count("\n") >= n, "the log did not reach %d lines" % n


def _everything(serve, capfd):
    out, err = capfd.readouterr()
    return serve.log.getvalue() + out + err


def _assert_clean(text):
    assert KEY not in text and MARKER not in text and "Bearer" not in text
    assert "authorization" not in text.lower()


def test_log_has_no_authorization_or_body(serve, stub, capfd):
    body = json.dumps({"model": TURBO, "stream": False, "messages": [{"content": MARKER}]})
    st, _, resp = serve.request("POST", CHAT, _h(stub), body)
    assert st == 200
    _wait_lines(serve, 1)
    text = _everything(serve, capfd)
    lines = serve.log.getvalue().splitlines()
    assert len(lines) == 1                                     # a log that is empty proves nothing
    assert lines[0] == "POST kitchen /v1/chat/completions 200 %d" % len(resp)
    _assert_clean(text)


def test_log_has_no_key_on_errors(serve, stub, capfd):
    other = {"X-Ttwui-Target": "http://127.0.0.1:1", "X-Ttwui-Device-Auth": "Bearer " + KEY}
    serve.request("GET", "/proxy/kitchen/v1/models", {"X-Ttwui-Device-Auth": "Bearer " + KEY})        # no target
    serve.request("GET", "/proxy/kitchen/v1/models", _h(stub, **{"X-Ttwui-Target": "ftp://x"}))  # bad target
    serve.request("GET", "/proxy/kitchen/__test/redirect?to=http%3A%2F%2F127.0.0.1%3A1%2Fx", _h(stub))
    serve.request("GET", "/proxy/kitchen/v1/models", other)                                       # upstream down
    a = threading.Thread(target=lambda: serve.request("POST", CHAT, _h(stub), '{"model":"slow/model"}'),
                         daemon=True)
    a.start()
    while stub.chat_models != ["slow/model"]:
        time.sleep(0.02)
    b = threading.Thread(target=lambda: serve.request("POST", CHAT, _h(stub), '{"model":"%s"}' % MARKER),
                         daemon=True)
    b.start()
    key = ("http",) + (stub.addr.split(":")[0], int(stub.addr.split(":")[1]))
    while serve.server.queue.counts(key) != (1, 1):
        time.sleep(0.02)
    st, _, _ = serve.request("POST", CHAT, _h(stub), '{"model":"%s"}' % MARKER)                  # 429
    assert st == 429
    stub.release_slow()
    a.join(10)
    b.join(10)
    _wait_lines(serve, 7)                                      # 4 errors, a, b and the 429
    lines = serve.log.getvalue().splitlines()
    assert [ln.split()[-2] for ln in lines[:4]] == ["400", "400", "502", "502"]
    assert "429" in [ln.split()[-2] for ln in lines]
    _assert_clean(_everything(serve, capfd))


def _walk(obj, needle, seen):
    """True when `needle` is in obj or anything reachable from it (containers and plain objects)."""
    if id(obj) in seen:
        return False
    seen.add(id(obj))
    if isinstance(obj, bytes):
        obj = obj.decode("latin-1")
    if isinstance(obj, str):
        return needle in obj
    if isinstance(obj, dict):
        return any(_walk(k, needle, seen) or _walk(v, needle, seen) for k, v in obj.items())
    if isinstance(obj, (list, tuple, set, frozenset)):
        return any(_walk(v, needle, seen) for v in obj)
    if hasattr(obj, "__dict__") and not isinstance(obj, type) and not callable(obj):
        return _walk(vars(obj), needle, seen)
    return False


def test_nothing_keeps_the_key(serve, stub):
    handlers = []
    cls = serve.server.RequestHandlerClass

    class Spy(cls):
        def setup(self):
            handlers.append(self)
            super().setup()

    serve.server.RequestHandlerClass = Spy
    for method, path, body in (("GET", "/proxy/kitchen/v1/models", None),
                               ("POST", CHAT, '{"model":"%s"}' % TURBO)):
        st, _, _ = serve.request(method, path, _h(stub), body)
        assert st == 200
    time.sleep(0.2)                                            # the handler thread ends after the answer
    assert len(handlers) == 2
    for h in handlers:
        assert not _walk(h, KEY, set()), "a handler holds the key"
    assert not _walk(serve.server, KEY, set()), "the server holds the key"
    assert not _walk(serve.server.queue, KEY, set())


def test_query_is_not_logged(serve, stub):
    # a query token may be a secret with or without "=", so the whole query is dropped (names too)
    serve.request("GET", "/proxy/kitchen/api/v1/statistics/week_usage?start_date=2026-01-01&x=a%20b", _h(stub))
    serve.request("GET", "/proxy/kitchen/v1/models?token=QVAL&sk-QKEY", _h(stub))
    serve.request("GET", "/index.html?sk-STATIC-KEY", {})
    _wait_lines(serve, 3)
    lines = serve.log.getvalue().splitlines()
    assert lines[0] == "GET kitchen /api/v1/statistics/week_usage 200 %s" % lines[0].split()[-1]
    assert lines[1].startswith("GET kitchen /v1/models 200 ")
    assert lines[2].startswith("GET - /index.html 200 ")
    text = "\n".join(lines)
    for secret in ("2026-01-01", "a%20b", "start_date", "QVAL", "sk-QKEY", "sk-STATIC-KEY", "?"):
        assert secret not in text, secret


def test_control_characters_do_not_forge_log_lines(serve):
    import socket
    c = socket.create_connection(("127.0.0.1", serve.port))
    c.sendall(b"GET /a\x01\x1b[31mFORGED HTTP/1.0\r\n\r\n")
    c.recv(4096)
    c.close()
    _wait_lines(serve, 1)
    log = serve.log.getvalue()
    assert log.count("\n") == 1 and "\x1b" not in log and "\x01" not in log
