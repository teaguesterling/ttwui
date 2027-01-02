import base64
import http.client
import json
import socket
import threading
import time

import pytest

from tests.py.conftest import ROOT, serve_module
from tests.stub_device import KEY, TURBO

M = serve_module()
CHAT = "/proxy/kitchen/v1/chat/completions"


def _raw(serve, data, read=4096):
    c = socket.create_connection(("127.0.0.1", serve.port), timeout=5)
    c.sendall(data)
    out = c.recv(read)
    c.close()
    return out


def _h(stub, **extra):
    h = {"X-Ttwui-Target": "http://" + stub.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}
    h.update(extra)
    return h


# -- Content-Length

@pytest.mark.parametrize("value", ["zz", "-5", "1e3", "+5", "5 5", "", "99999999999999999999"],
                         ids=["letters", "negative", "exponent", "plus", "space", "empty", "huge"])
def test_bad_content_length_is_400(serve, stub, value):
    raw = ("POST %s HTTP/1.0\r\nHost: localhost\r\nX-Ttwui-Target: http://%s\r\nContent-Length: %s\r\n\r\n{}"
           % (CHAT, stub.addr, value)).encode()
    out = _raw(serve, raw)
    status = out.split(b"\r\n")[0]
    assert b" 400 " in status or (value in ("", "99999999999999999999") and b" 413 " in status), out
    assert stub.requests == []
    end = time.time() + 5
    while not serve.log.getvalue() and time.time() < end:   # the log line follows the answer
        time.sleep(0.02)
    assert serve.log.getvalue().count("\n") == 1


def test_body_over_the_cap_is_413_and_not_read_into_memory(serve, stub):
    assert M.MAX_REQUEST_BODY == 1024 * 1024
    raw = ("POST %s HTTP/1.0\r\nHost: localhost\r\nX-Ttwui-Target: http://%s\r\nContent-Length: %d\r\n\r\n"
           % (CHAT, stub.addr, M.MAX_REQUEST_BODY + 1)).encode()
    out = _raw(serve, raw)
    assert b" 413 " in out.split(b"\r\n")[0] and stub.requests == []


def test_body_at_the_cap_is_forwarded(serve, stub):
    base = json.dumps({"model": TURBO, "pad": "", "messages": []})
    body = json.dumps({"model": TURBO, "pad": "x" * (M.MAX_REQUEST_BODY - len(base)), "messages": []})
    assert len(body) == M.MAX_REQUEST_BODY
    st, _, _ = serve.request("POST", CHAT, _h(stub, **{"Content-Type": "application/json"}), body)
    assert st == 200


# -- socket timeout in both modes

def test_a_stalled_client_is_dropped_without_tls(start_serve):
    s = start_serve(client_timeout=0.3)
    c = socket.create_connection(("127.0.0.1", s.port), timeout=5)
    c.sendall(b"GET / HTTP/1.1\r\nHost: local")           # never finishes the request
    t0 = time.time()
    assert c.recv(100) == b""                              # the server closed; without a timeout this blocks
    assert time.time() - t0 < 4
    c.close()


def test_the_default_timeout_is_set_without_tls(serve):
    assert M.CLIENT_TIMEOUT == 60
    assert serve.server.RequestHandlerClass.timeout == M.CLIENT_TIMEOUT


def test_a_slow_device_answer_is_not_cut_by_the_client_timeout(start_serve, stub):
    s = start_serve(client_timeout=0.3)
    result = []
    body = json.dumps({"model": "slow/model", "stream": False, "messages": []})
    t = threading.Thread(target=lambda: result.append(
        s.request("POST", CHAT, _h(stub, **{"Content-Type": "application/json"}), body)), daemon=True)
    t.start()
    time.sleep(1.0)                                        # three client timeouts pass with no byte to send
    stub.release_slow()
    t.join(10)
    assert result and result[0][0] == 200


# -- static path

@pytest.mark.parametrize("path", ["/%00", "/index.html%00", "/%00/../index.html", "/a%00b/c"])
def test_nul_in_static_path_is_404(serve, path):
    out = _raw(serve, ("GET %s HTTP/1.0\r\nHost: localhost\r\n\r\n" % path).encode())
    assert b" 404 " in out.split(b"\r\n")[0], out


def test_very_long_static_name_is_404(serve):
    out = _raw(serve, ("GET /%s HTTP/1.0\r\nHost: localhost\r\n\r\n" % ("a" * 5000)).encode())
    assert b" 404 " in out.split(b"\r\n")[0], out


# -- Basic scheme

@pytest.mark.parametrize("scheme", ["Basic", "basic", "BASIC", "bAsIc"])
def test_basic_scheme_is_case_insensitive(start_serve, scheme):
    s = start_serve(password="test-password-1")
    tok = base64.b64encode(b"u:test-password-1").decode()
    assert s.request("GET", "/", {"Authorization": "%s %s" % (scheme, tok)})[0] == 200
    bad = base64.b64encode(b"u:nope").decode()
    assert s.request("GET", "/", {"Authorization": "%s %s" % (scheme, bad)})[0] == 401


# -- IPv6 listen

def test_ipv6_loopback_host_listens_on_ipv6():
    try:
        probe = socket.socket(socket.AF_INET6)
        probe.bind(("::1", 0))
        probe.close()
    except OSError as e:
        pytest.skip("this host cannot bind ::1: %s" % e)
    server, rc = M.server_from_args(["--host", "::1", "--port", "0"])
    assert rc is None
    try:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        c = http.client.HTTPConnection("::1", server.server_address[1], timeout=10)
        c.request("GET", "/proxy/")
        assert c.getresponse().status == 200
        c.close()
    finally:
        server.shutdown()
        server.server_close()


# ---- CISO PR 16 Low 3: an absolute-form request line is refused (400), so the route test and the proxy see one path ----
def test_an_absolute_form_request_line_is_refused_before_the_proxy(start_serve, stub):
    import json
    from tests.stub_device import KEY
    s = start_serve()
    target = "http://127.0.0.1:%d/proxy/kitchen/v1/models" % s.port
    h = {"X-Ttwui-Target": "http://" + stub.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}
    st, _, body = s.request("GET", target, h)
    assert st == 400 and json.loads(body) == {"error": "bad_request_target"}
    assert stub.requests == []
    # the same request in origin form reaches the device: the refusal is about the form, not the route
    assert s.request("GET", "/proxy/kitchen/v1/models", h)[0] == 200


def test_an_absolute_form_request_line_is_refused_for_a_page_too(start_serve):
    s = start_serve()
    st, _, body = s.request("GET", "http://127.0.0.1:%d/index.html" % s.port)
    assert st == 400
