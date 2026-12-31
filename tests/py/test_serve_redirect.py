import json
from urllib.parse import quote

import pytest

from tests.py.conftest import OpenAllowlist
from tests.stub_device import KEY, StubDevice


@pytest.fixture
def serve(start_serve):
    # these tests send stub aid paths and queries that no tool record lists (the allowlist has its own tests)
    return start_serve(allowlist=OpenAllowlist())


@pytest.fixture
def other():
    s = StubDevice()
    s.addr = s.start()
    try:
        yield s
    finally:
        s.stop()


def _get(serve, stub, path, key=True):
    h = {"X-Ttwui-Target": "http://" + stub.addr}
    if key:
        h["X-Ttwui-Device-Auth"] = "Bearer " + KEY
    return serve.request("GET", "/proxy/kitchen" + path, h)


def _chain(n):
    loc = "/v1/models"
    for _ in range(n):
        loc = "/__test/redirect?to=" + quote(loc, safe="")
    return loc


def _refused(st, body):
    assert st == 502 and json.loads(body) == {"error": "redirect_refused"}


def test_same_host_redirect_is_followed(serve, stub):
    st, _, body = _get(serve, stub, "/api/v1/models")
    assert st == 200 and json.loads(body)["models"]
    assert [r["path"] for r in stub.requests] == ["/api/v1/models", "/api/v1/models/"]
    assert all(r["had_auth"] for r in stub.requests)


def test_three_hops_are_followed(serve, stub):
    st, _, body = _get(serve, stub, _chain(3))
    assert st == 200 and json.loads(body)["object"] == "list"


def test_other_host_redirect_with_key_is_refused(serve, stub, other):
    to = "http://localhost:%s/x" % other.addr.split(":")[1]
    st, _, body = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""))
    _refused(st, body)
    assert other.requests == []


def test_other_port_counts_as_other_host(serve, stub, other):
    to = "http://%s/x" % other.addr   # same host name, other port
    st, _, body = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""))
    _refused(st, body)
    assert other.requests == []


def test_other_scheme_is_refused(serve, stub):
    to = "https://%s/x" % stub.addr
    st, _, body = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""))
    _refused(st, body)
    assert len(stub.requests) == 1


def test_user_part_in_location_is_refused(serve, stub):
    to = "http://user@%s/x" % stub.addr
    st, _, body = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""))
    _refused(st, body)


def test_more_than_three_hops_is_refused(serve, stub):
    st, _, body = _get(serve, stub, _chain(4))
    _refused(st, body)


def test_redirect_without_key_is_passed_through(serve, stub, other):
    to = "http://%s/x" % other.addr
    st, h, _ = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""), key=False)
    assert st == 302 and h["Location"] == to
    assert other.requests == [] and len(stub.requests) == 1


class _Recorder:
    """A fake device: POST /a answers `code` with Location /b; anything on /b answers 200."""

    def __init__(self, code):
        import threading
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        self.seen, rec = [], self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _go(self):
                n = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(n) if n else b""
                rec.seen.append((self.command, self.path, body, self.headers.get("Content-Type"),
                                 self.headers.get("Authorization")))
                if self.path == "/a":
                    self.send_response(code)
                    self.send_header("Location", "/b")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                else:
                    self.send_response(200)
                    self.send_header("Content-Length", "2")
                    self.end_headers()
                    self.wfile.write(b"ok")

            do_GET = do_POST = _go

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.addr = "127.0.0.1:%d" % self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()


def _post_redirect(serve, code):
    rec = _Recorder(code)
    try:
        st, _, body = serve.request("POST", "/proxy/kitchen/a", {
            "X-Ttwui-Target": "http://" + rec.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY,
            "Content-Type": "application/json"}, '{"secret":"BODY-1"}')
        return st, body, rec.seen
    finally:
        rec.stop()


class _Scripted:
    """An allowlist that allows these (method, path) pairs and nothing else."""

    def __init__(self, *pairs):
        self.pairs = set(pairs)

    def allows(self, method, path):
        return (method, path) in self.pairs


def test_a_followed_hop_is_checked_against_the_allowlist(start_serve):
    rec = _Recorder(302)                 # GET /a answers 302 to /b
    try:
        h = {"X-Ttwui-Target": "http://" + rec.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}
        s = start_serve(allowlist=_Scripted(("GET", "/a")))
        st, _, body = s.request("GET", "/proxy/kitchen/a", h)
        assert st == 403 and json.loads(body) == {"error": "path_not_allowed"}
        assert [r[1] for r in rec.seen] == ["/a"]          # /b was never requested
        s2 = start_serve(allowlist=_Scripted(("GET", "/a"), ("GET", "/b")))
        st, _, body = s2.request("GET", "/proxy/kitchen/a", h)
        assert st == 200 and body == b"ok"
        assert [r[1] for r in rec.seen] == ["/a", "/a", "/b"]
    finally:
        rec.stop()


def test_a_hop_after_a_post_is_checked_as_a_get(start_serve):
    rec = _Recorder(303)                 # POST /a answers 303; the hop is GET /b
    try:
        h = {"X-Ttwui-Target": "http://" + rec.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}
        s = start_serve(allowlist=_Scripted(("POST", "/a"), ("POST", "/b")))
        assert s.request("POST", "/proxy/kitchen/a", h, b"{}")[0] == 403       # POST /b would not be the hop
        s2 = start_serve(allowlist=_Scripted(("POST", "/a"), ("GET", "/b")))
        assert s2.request("POST", "/proxy/kitchen/a", h, b"{}")[0] == 200
    finally:
        rec.stop()


@pytest.mark.parametrize("code", [301, 302, 303])
def test_post_redirect_becomes_get_without_body(serve, code):
    st, body, seen = _post_redirect(serve, code)
    assert st == 200 and body == b"ok"
    assert seen[0][:3] == ("POST", "/a", b'{"secret":"BODY-1"}')
    assert seen[1][0] == "GET" and seen[1][1] == "/b" and seen[1][2] == b"" and seen[1][3] is None
    assert seen[1][4] == "Bearer " + KEY                    # the key still goes to the same host


@pytest.mark.parametrize("code", [307, 308])
def test_307_and_308_keep_method_and_body(serve, code):
    st, _, seen = _post_redirect(serve, code)
    assert st == 200 and seen[1][:3] == ("POST", "/b", b'{"secret":"BODY-1"}')
